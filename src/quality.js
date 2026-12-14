export const QUALITY = {
  veryLow:{label:'Çok Düşük', description:'Düz binalar, az arazi üçgeni ve seyrek ağaçlar.', grid:6, trees:3.4, treeSides:4, pixels:.8, bridgeDetail:0, shadows:0, render:1440},
  low:{label:'Düşük', description:'Düz binalar ve hafif arazi, ağaç ve köprü ayrıntısı.', grid:3, trees:1.95, treeSides:5, pixels:1, bridgeDetail:1, shadows:0, render:1800},
  high:{label:'Yüksek', description:'Düz binalar, normal arazi, ağaçlar ve köprü ayrıntısı.', grid:1, trees:1, treeSides:6, pixels:1.5, bridgeDetail:2, shadows:0, render:2400},
  max:{label:'Max', description:'Pencere ve çatı geometrisi, yol çizgileri ve gölgeler.', grid:1, trees:.77, treeSides:8, pixels:2, bridgeDetail:2, shadows:2048, render:3000,detailed:true},
  xmax:{label:'XMax', description:'Ayrıntılı pencere çerçeveleri, çatı ekipmanı, şeritler, bordürler ve 4K PNG.', grid:1, trees:.62, treeSides:10, pixels:2, bridgeDetail:3, shadows:4096, render:3840,detailed:true,extra:true},
};

export function terrainAtQuality(data, stride) {
  if (stride===1) return data;
  const {columns,rows,values,min,max}=data.terrain;
  const cols=Math.max(2,Math.ceil((columns-1)/stride)+1), lines=Math.max(2,Math.ceil((rows-1)/stride)+1);
  const reduced=[];
  for (let j=0;j<lines;j++) for (let i=0;i<cols;i++) {
    const x=i*(columns-1)/(cols-1), y=j*(rows-1)/(lines-1);
    const a=Math.floor(x),b=Math.floor(y),u=x-a,v=y-b;
    const ix=Math.min(a+1,columns-1),iy=Math.min(b+1,rows-1);
    const south=values[b*columns+a]*(1-u)+values[b*columns+ix]*u;
    const north=values[iy*columns+a]*(1-u)+values[iy*columns+ix]*u;
    reduced.push(south*(1-v)+north*v);
  }
  return {...data,terrain:{...data.terrain,columns:cols,rows:lines,values:reduced,min,max}};
}
