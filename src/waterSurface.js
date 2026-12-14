import {difference,footprintIndex,footprintMask} from './footprints.js';
import {containsPoint} from './geo.js';

export function shoreline(features,surface,sea,step) {
  const index=footprintIndex(step), occupied=footprintIndex(step), mask=footprintMask(step);
  const levels=new Map(), patches=[];
  const stats={polygons:features.length,clippingErrors:0};
  const clipError=()=>stats.clippingErrors++;
  const key=point=>point.map(value=>Math.round(value*10)).join(',');
  const parent=features.map((_,i)=>i), knots=new Map(), elevations=new Map();
  function root(i) {
    while(parent[i]!==i) {parent[i]=parent[parent[i]];i=parent[i];}
    return i;
  }
  for(const [i,{rings,kind}] of features.entries()) {
    if(kind==='ocean') continue;
    for(const point of rings[0]) {
      const id=`${kind}:${key(point)}`;
      if(knots.has(id)) parent[root(i)]=root(knots.get(id));
      else knots.set(id,i);
    }
  }
  for(const [i,{rings,kind}] of features.entries()) {
    if(kind==='ocean') continue;
    const id=root(i);
    if(!elevations.has(id)) elevations.set(id,[]);
    for(const point of rings[0].slice(0,-1)) elevations.get(id).push(surface.sample(point));
  }
  for(const [id,samples] of elevations) {
    samples.sort((a,b)=>a-b);
    levels.set(id,samples[Math.floor(samples.length*.35)]+.13);
  }
  for(const [i,feature] of features.entries()) {
    const {rings,kind}=feature, level=kind==='ocean'?Math.max(0,sea)+.35:levels.get(root(i));
    index.add(rings,level);
    mask.add(rings,level);
    const pieces=difference(rings,occupied.near(rings[0]).map(item=>item.rings),clipError);
    for(const polygon of pieces) {
      occupied.add(polygon,level);
      patches.push({rings:polygon,level});
    }
  }
  function cut(rings) {
    const {coverage,crossings}=mask.classify(rings[0]);
    if(coverage.length) return [];
    return difference(rings,crossings.map(item=>item.rings),clipError);
  }
  function levelAt([x,y]) {
    const bounds=[[x-.02,y-.02],[x+.02,y+.02]];
    return index.near(bounds).find(({rings})=>containsPoint([x,y],rings))?.value;
  }
  return {cut,patches,levelAt,stats};
}
