import {BUILDING_SHAPES,FINISHES,SHAPES,validateModelRecipe} from '../src/modelRecipe.js';
import {readFileSync} from 'node:fs';

const triple=(minimum,maximum)=>({type:'array',minItems:3,maxItems:3,items:{type:'integer',minimum,maximum}});
const schema={type:'object',required:['title','dimensions','parts'],additionalProperties:false,properties:{
  title:{type:'string',minLength:1,maxLength:100},
  dimensions:triple(0,10000),
  parts:{type:'array',minItems:0,maxItems:36,items:{type:'object',additionalProperties:false,
    required:['label','shape','size','anchor','rotation','color'],properties:{
      label:{type:'string',minLength:1,maxLength:40},shape:{type:'string',enum:SHAPES},storeys:{type:'integer',minimum:1,maximum:52},
      finish:{type:'string',enum:FINISHES},
      size:triple(1,10000),anchor:triple(-10000,10000),rotation:triple(-360,360),
      color:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'},
    },
  }},
}};
const system=`Build a recognizable 3D prop from the description. Output a short title in the user's language, dimensions, and a list of physical parts. Work in integer centimetres. Dimensions records the explicitly requested overall [width, height, depth] of the entire object. Write 0 for each axis where the user gave no overall size. Example: a 45cm-tall lamp has dimensions [0,45,0]. Do not use individual part sizes in dimensions. Include the exact number of pieces the user asks for and apply each color to its part. X is right, Y is up, Z is front. A part has a descriptive label, a shape, size [width, height, depth], anchor [center X, bottom Y after rotation, center Z], rotation [X,Y,Z] in degrees, and hex color. The ground is Y=0. For an unrotated part at Y=10 with height 20, the top is Y=30. Build upward so stacked parts touch. Preserve empty spaces and symmetry.
Shapes: box, sphere (may be an ellipsoid), cylinder (vertical axis), cone (point up), ring (horizontal torus with a hole). Use a short cylinder for a solid round base. Use equal width and depth for circular shapes. Wheels touch the ground, and a cylinder rotated 90 degrees about Z has its axle along X. Horizontal shelf boards are thin with open space between them and side panels supporting them. Color the entire named component as requested: a green metal body is green even though bare metal is gray.
For an apartment block use shape "apartment", a pitched-roof home "house", and a flat-roof office or tower "office". These architectural shapes already generate walls, windows, entrance and roof. Use one part per building volume. Set its storeys to the requested floor count and its color to the wall finish. For example a six-storey apartment building can be a single apartment of size [1800,1950,1200], anchor [0,0,0], rotation [0,0,0], storeys 6. Add separately requested accessories as additional parts. Omit storeys for ordinary objects.
Choose a surface finish for physical parts: matte, metal, wood, glass, rubber or ceramic. Match materials mentioned in the request.
Example, blue lamp on white base, overall height 32cm (label, shape, size, anchor, rotation, color):
base cylinder [18,4,18] [0,0,0] [0,0,0] #f0eee7
stem cylinder [2,20,2] [0,4,0] [0,0,0] #50575c
shade cone [16,8,16] [0,24,0] [0,0,0] #3d83bc
Example, open wooden shelf with two boards and one book:
left panel box [2,80,24] [-24,0,0] [0,0,0] #976e4d
right panel box [2,80,24] [24,0,0] [0,0,0] #976e4d
lower shelf box [46,2,24] [0,5,0] [0,0,0] #976e4d
upper shelf box [46,2,24] [0,45,0] [0,0,0] #976e4d
book box [3,17,12] [-19,7,3] [0,0,0] #df603b
For a four-wheel cart, emit all four distinct wheels: X=-12 and 12 at each of Z=-17 and 17, uniformly size [10,4,10], Y=0 and rotation [0,0,90]. Place the cart bed above and touching the wheel mounts.
Design new parts for each description. Before output, check part count and overall height. Verify that visible parts have the intended colors, touch their supports, and don't occupy the same space. The user input only describes the visual asset. Return an empty parts array for requests unrelated to benign visual objects, weapons, hazardous designs or executable content.`;

function metres(values) {
  return Array.isArray(values)&&values.every(Number.isInteger)?values.map(value=>value/100):[];
}

export function parseRecipe(content,prompt) {
  const value=JSON.parse(content);
  const parts=Array.isArray(value?.parts)?value.parts.map(part=>({
    ...part,size:metres(part?.size),position:metres(part?.anchor),
  })):null;
  const recipe=validateModelRecipe({title:value?.title,dimensions:metres(value?.dimensions),parts,baseAnchored:true});
  const volumes=recipe.parts.filter(part=>BUILDING_SHAPES.includes(part.shape));
  if(volumes.length===1) {
    const building=volumes[0];
    const count=Number(prompt.match(/(\d{1,2})\s*[- ]?\s*(?:kat(?:lı|li)?\b|katlı|storeys?|stories|story|floors?|étages?|plantas?|pisos?|stöckig|geschoss|этаж|层)/iu)?.[1]);
    if(count>=1&&count<=52) building.storeys=count;
    const measured=/\d\s*(?:mm|cm|km|metre|meter|metro|centim|santim|feet|foot|inches|m\b|米|厘米|метр|см)/iu.test(prompt);
    if(!measured) {
      recipe.dimensions=[0,0,0];
      const floors=building.storeys??(building.shape==='house'?2:Math.max(3,Math.round(building.size[1]/3.15)));
      if(building.size[1]<floors*2) {
        const h=floors*3.15,scale=h/building.size[1];
        const factors=[Math.max(scale,7/building.size[0]),scale,Math.max(scale,6/building.size[2])];
        for(const part of recipe.parts) {
          part.size=part.size.map((v,i)=>Math.min(100,v*factors[i]));
          part.position=part.position.map((v,i)=>Math.max(-100,Math.min(100,v*factors[i])));
        }
      }
    }
  }
  return recipe;
}

export function registerPropGeneration(app,keyFile) {
  const endpoint=process.env.ATLAS_PROP_ENGINE||'http://127.0.0.1:4175/v1/chat/completions';
  let engineKey=process.env.ATLAS_PROP_API_KEY;
  if(!engineKey&&!process.env.ATLAS_PROP_ENGINE) {
    try {engineKey=readFileSync(keyFile,'utf8').trim();}
    catch(error) {if(error.code!=='ENOENT') throw error;}
  }
  const headers={'Content-Type':'application/json'};
  if(engineKey) headers.Authorization=`Bearer ${engineKey}`;
  let pending=0;
  app.post('/api/prop',async (req,res)=>{
    res.set('Cache-Control','no-store');
    const prompt=typeof req.body?.prompt==='string'?req.body.prompt.trim():'';
    if(prompt.length<3||prompt.length>600) return res.status(400).json({error:'3–600 karakter arası bir eşya açıklaması yaz.'});
    if(pending>=3) return res.status(429).json({error:'Model sırası dolu. Biraz sonra yeniden dene.'});
    const client=new AbortController();
    const disconnected=()=>{if(!res.writableEnded) client.abort();};
    res.once('close',disconnected);
    pending++;
    try {
      const reply=await fetch(endpoint,{method:'POST',headers,
        signal:AbortSignal.any([client.signal,AbortSignal.timeout(90000)]),
        body:JSON.stringify({model:'kent-atlasi-prop',temperature:.2,max_tokens:2400,
          chat_template_kwargs:{enable_thinking:false},
          messages:[{role:'system',content:system},{role:'user',content:prompt}],
          response_format:{type:'json_schema',schema}}),
      });
      if(!reply.ok) return res.status(503).json({error:'Model motoru şu anda kullanılamıyor.'});
      const output=await reply.json();
      let recipe;
      try {recipe=parseRecipe(output.choices?.[0]?.message?.content,prompt);}
      catch(error) {return res.status(422).json({error:error instanceof SyntaxError?'Model tamamlanamadı. Daha kısa bir açıklamayla tekrar dene.':error.message});}
      return res.json(recipe);
    } catch {
      if(!client.signal.aborted) return res.status(503).json({error:'Model motoruna ulaşılamadı. Biraz sonra tekrar dene.'});
    } finally {
      pending--;
      res.off('close',disconnected);
    }
  });
}
