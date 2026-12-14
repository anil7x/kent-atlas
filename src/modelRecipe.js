export const BUILDING_SHAPES=['apartment','house','office'];
export const SHAPES=['box','sphere','cylinder','cone','ring',...BUILDING_SHAPES];
export const FINISHES=['matte','metal','wood','glass','rubber','ceramic'];

// Preserve explicit wall finishes when the text model substitutes another colour.
const facadeColors={'kum rengi':'#ccb891',beyaz:'#ece8df',gri:'#9ca1a3',kırmızı:'#a34639',mavi:'#577e9c',
  yeşil:'#768c70',sarı:'#d5ad67',bej:'#d1c0a5',siyah:'#353a40','sand-colored':'#ccb891',white:'#ece8df',
  grey:'#9ca1a3',gray:'#9ca1a3',red:'#a34639',blue:'#577e9c',green:'#768c70',beige:'#d1c0a5'};

export function applyFacadeFinish(recipe,prompt) {
  const buildings=recipe.parts.filter(part=>BUILDING_SHAPES.includes(part.shape));
  if(buildings.length!==1) return recipe;
  const match=prompt.toLocaleLowerCase('tr').match(/(?:^|[\s,])([#\p{L}-]+(?: rengi)?)\s+(?:cephe|dış cephe|façade|facade|exterior)/u);
  const word=match?.[1],color=Object.hasOwn(facadeColors,word)?facadeColors[word]:(/^#[a-f0-9]{6}$/.test(word)?word:null);
  if(!color||color===buildings[0].color) return recipe;
  return {...recipe,title:prompt.replace(/[.!?]+$/,'').slice(0,80),parts:recipe.parts.map(p=>p===buildings[0]?{...p,color}:p)};
}

export function validateModelRecipe(value) {
  if(!value||typeof value.title!=='string'||!value.title.trim()||!Array.isArray(value.parts)||value.parts.length>36) {
    throw new Error('3B model tarifi geçersiz.');
  }
  if(!value.parts.length) throw new Error('Bu açıklamadan eşya üretilemedi. Gündelik bir nesneyi ve biçimini tarif et.');
  const triplet=(value,min,max)=>Array.isArray(value)&&value.length===3&&value.every(n=>Number.isFinite(n)&&n>=min&&n<=max);
  const dimensions=triplet(value.dimensions,0,100)?value.dimensions:[0,0,0];
  const parts=value.parts.map(part=>{
    if(!part||!SHAPES.includes(part.shape)||!triplet(part.size,.003,100)||!triplet(part.position,-100,100)||
      !triplet(part.rotation,-360,360)||typeof part.color!=='string'||!/^#[0-9a-f]{6}$/i.test(part.color)) {
      throw new Error('3B modelin bir parçası geçersiz. Açıklamayı sadeleştirip tekrar dene.');
    }
    const label=typeof part.label==='string'?part.label.trim().slice(0,40):'';
    const storeys=BUILDING_SHAPES.includes(part.shape)&&Number.isInteger(part.storeys)&&part.storeys>=1&&part.storeys<=52?{storeys:part.storeys}:{};
    const finish=FINISHES.includes(part.finish)?{finish:part.finish}:{};
    return {shape:part.shape,size:part.size,position:part.position,rotation:part.rotation,color:part.color,label,...storeys,...finish};
  });
  return {title:value.title.trim().slice(0,100),dimensions,baseAnchored:value.baseAnchored===true,parts};
}
