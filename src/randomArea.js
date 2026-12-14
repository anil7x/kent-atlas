import {createHarborCity} from './harborCity.js';
import {close,mix,divisions,quadPoint,lot} from './cityGeometry.js';
﻿import {EARTH} from './geo.js';
import {MAP_DETAILS} from './plans.js';
import {clamp} from './terrain.js';

const types=['city','coast','mountain','forest'];
const grids={sd:37,hd:65,fhd:81,qhd:105,uhd:129,fuhd:161};
export function validateGeneratedMap(recipe,maxArea=Infinity) {
  const {area,kind,seed}=recipe??{};
  if(!Number.isFinite(area)||area<.01) throw new Error('En az 0,01 km² gir.');
  if(area>maxArea) throw new Error(`Bu planla en fazla ${maxArea} km² oluşturabilirsin.`);
  if(area>4*Math.PI*EARTH**2/1e6) throw new Error('Bu arazi türü için daha küçük bir alan gir.');
  if(!types.includes(kind)||!Number.isInteger(seed)||seed<0||seed>0xffffffff) {
    throw new Error('Kent Atlası proje dosyası geçersiz.');
  }
  if(recipe.layout!==undefined) {
    if(recipe.layout!=='harbor'||!['city','coast'].includes(kind)) throw new Error('Kent Atlası proje dosyası geçersiz.');
    return {area,kind,seed,layout:'harbor'};
  }
  return {area,kind,seed};
}

export function randomMapRecipe(area,kind,maxArea) {
  const seed=crypto.getRandomValues(new Uint32Array(1))[0];
  const terrain=kind==='any'?types[seed%types.length]:kind;
  return validateGeneratedMap({area,kind:terrain,seed,layout:['city','coast'].includes(terrain)?'harbor':undefined},maxArea);
}

function seeded(seed) {
  return () => {
    seed=(seed+0x6d2b79f5)>>>0;
    let value=Math.imul(seed^(seed>>>15),seed|1);
    value^=value+Math.imul(value^(value>>>7),value|61);
    return ((value^(value>>>14))>>>0)/4294967296;
  };
}

export function createGeneratedScene(recipe,{resolution='hd',mapDetail='normal'}={}) {
  const generatedMap=validateGeneratedMap(recipe);
  const {area,kind,seed}=generatedMap,rng=seeded(seed);
  const grid=Math.max(17,Math.round((grids[resolution]??grids.hd)*(MAP_DETAILS[mapDetail]?.grid??1)));
  if(generatedMap.layout==='harbor') return createHarborCity(generatedMap,rng,grid,mapDetail);
  const width=Math.sqrt(area*1e6),depth=area*1e6/width;
  const urban=kind==='city'||kind==='coast';
  const mountain=kind==='mountain';
  const columns=clamp(Math.round(width/(urban?141:192)),5,29);
  const rows=clamp(Math.round(depth/(urban?129:172)),5,27);
  const xs=divisions(columns,rng),ys=divisions(rows,rng);
  const phase=rng()*Math.PI*2, bend=.075+rng()*.07;
  const waterColumn=kind==='city'?Math.floor(columns*(.51+rng()*.13)):kind==='coast'?Math.floor(columns*.72):columns;
  const coast=kind==='coast', river=kind==='city';
  const curve=v=>bend*Math.sin(v*5.1+phase);
  const point=(u,v)=>[
    width*(u-.5+curve(v)*Math.sin(Math.PI*u)),
    depth*(v-.5+.085*Math.sin(u*6.5+phase)*Math.sin(Math.PI*v)),
  ];
  const nodes=ys.map(v=>xs.map(u=>point(u,v)));
  const features={buildings:[],roads:[],water:[],waterways:[],green:[],detailPoints:[]};
  const wetColumn=i=>river?i===waterColumn:coast&&i>=waterColumn;
  if(urban) {
    const coastInset=Math.min(.19,12/(width*(xs[waterColumn+1]-xs[waterColumn])));
    const left=nodes.map(row=>mix(row[waterColumn],row[waterColumn+1],coastInset));
    const right=nodes.map(row=>coast?row.at(-1):mix(row[waterColumn+1],row[waterColumn],coastInset));
    features.water.push({kind:'ocean',rings:[close([...left,...right.reverse()])]});
  }
  const roadScale=clamp(width/280,.46,1);
  function road(a,b,major=false,bridge=false,service=false) {
    features.roads.push({segment:[a,b],kind:major?'primary':service?'service':'minor',
      width:(major?13:service?4.3:6.6)*roadScale,lanes:major?4:2,bridge,layer:bridge?1:0});
  }
  const primaryRow=Math.floor(rows*(.41+rng()*.17));
  const primaryColumn=Math.floor(columns*(.22+rng()*.15));
  for(let j=1;j<rows;j++) for(let i=0;i<columns;i++) {
    const wet=wetColumn(i), crossing=river&&wet&&width<=20000&&(j===primaryRow||j%4===1);
    if(wet&&!crossing) continue;
    road(nodes[j][i],nodes[j][i+1],j===primaryRow||crossing,crossing);
  }
  for(let j=0;j<rows;j++) for(let i=1;i<columns;i++) {
    if(coast&&i>waterColumn) continue;
    const a=nodes[j][i],b=nodes[j+1][i];
    const junction=mix(a,b,.5);
    road(a,junction,i===primaryColumn);
    road(junction,b,i===primaryColumn);
  }

  const townX=urban?.34:.46+rng()*.08, townY=.36+rng()*.27;
  for(let j=0;j<rows;j++) for(let i=0;i<columns;i++) {
    if(wetColumn(i)) continue;
    const block=[nodes[j][i],nodes[j][i+1],nodes[j+1][i+1],nodes[j+1][i]];
    const u=(xs[i]+xs[i+1])/2,v=(ys[j]+ys[j+1])/2;
    const distance=Math.hypot((u-townX)*(mountain?2.8:1.24),(v-townY)*.96);
    const isPark=urban ? rng()<(.10+distance*.21) : distance>.22+rng()*.11;
    if(isPark) {
      features.green.push({kind:urban&&rng()<.58?'park':'forest',rings:[lot(block,.13,.15,.87,.85)]});
      continue;
    }
    const lotWidth=width*(xs[i+1]-xs[i]),lotDepth=depth*(ys[j+1]-ys[j]);
    const lots=clamp(Math.floor(lotWidth/(urban?23:32)),1,6);
    const split=urban&&lotDepth>105&&rng()<.77;
    if(split) road(quadPoint(block,0,.5),quadPoint(block,1,.5),false,false,true);
    for(let row=0;row<2;row++) for(let parcel=0;parcel<lots;parcel++) {
      if(rng()<(urban?.08:.42)) continue;
      const centerX=(parcel+.5)/lots, centerY=row===0?.28:.72;
      const sizeX=Math.min((.3+rng()*.12)/lots,(urban?31:12)/lotWidth);
      const sizeY=Math.min(.1+rng()*.08,(urban?28:10)/lotDepth);
      const central=urban?Math.max(0,1-distance/.28):0;
      const office=urban&&rng()<central*.42&&width>=250;
      const house=!urban||(!office&&rng()>.37+central*.46);
      const height=house?4.4+rng()*4 : office?28+rng()*(35+central*63):8.5+rng()*(12+central*16);
      const corner=!house&&rng()<.27?Math.min(sizeX,sizeY)*.56:0;
      const rings=[lot(block,centerX-sizeX,centerY-sizeY,centerX+sizeX,centerY+sizeY,corner)];
      features.buildings.push({kind:house?'house':office?'office':'apartments',height,minHeight:0,rings,
        roofPitch:house?.26+rng()*.22:undefined});
    }
  }

  const values=[];
  const relief=Math.min(width*(mountain?.122:urban?.007:.03),mountain?620:urban?30:170);
  for(let j=0;j<grid;j++) for(let i=0;i<grid;i++) {
    const u=i/(grid-1),v=j/(grid-1);
    const wave=(Math.sin(u*9+phase)*Math.sin(v*7-phase)+1)*.5;
    const bank=urban?clamp(Math.abs(u-(xs[waterColumn]+curve(v)))*5,.10,1):1;
    const ridge=mountain?Math.min(1,Math.abs(u-.5-curve(v))*2.9)**1.55:1;
    values.push(1.1+relief*ridge*bank*(.26+wave*.74));
  }
  return {generatedMap,area,width,depth,mapDetail,warnings:[],features,
    terrain:{columns:grid,rows:grid,values,min:Math.min(...values),max:Math.max(...values),available:true}};
}
