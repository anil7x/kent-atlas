import {Color} from 'three';
import {clamp,vertex} from './terrain.js';
import {containsPoint} from './geo.js';
import {difference,footprintIndex,footprintMask,ringOf,triangles} from './footprints.js';

const widths={motorway:15,trunk:12,primary:10,secondary:8.5,tertiary:7,minor:5.8,service:3.7,track:3.1,path:1.8,pedestrian:3};
const limits=new Set(['motorway','trunk','primary','secondary','tertiary','minor']);
const paint=new Color('#e5e7dd'), curb=new Color('#adb5b4');
const pointKey=point=>point.map(value=>Math.round(value*20)).join(',');

export function roadWidth(road) {
  if(road.width>0) return clamp(road.width,1,52);
  if(road.lanes>0) return clamp(road.lanes,1,12)*(road.kind==='motorway'?3.55:3.2)+.55;
  if(road.ramp) return road.kind==='motorway'?4.3:3.8;
  const width=widths[road.kind]??4.5;
  return road.oneway&&limits.has(road.kind)?width*.68:width;
}

function section(road,width) {
  const [p,q]=road.segment;
  const [a,b]=p[0]<q[0]||p[0]===q[0]&&p[1]<q[1]?[p,q]:[q,p];
  const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
  if(length<.05) return null;
  const u=[dx/length,dy/length], normal=[-u[1],u[0]];
  const at=(s,t=0)=>[a[0]+u[0]*s+normal[0]*t,a[1]+u[1]*s+normal[1]*t];
  const rect=(s,e,l,r)=>[at(s,l),at(e,l),at(e,r),at(s,r)];
  return {road,a,b,u,at,rect,width,length};
}

export function prepareRoadLayout(features,{water=[],buildings=[],step=96,isWater=false}={}) {
  const nodes=new Map(), source=footprintIndex(step), occupied=footprintMask(step), blockers=footprintMask(step);
  for(const feature of water) blockers.add(feature.rings,'water');
  for(const feature of buildings) blockers.add(feature.rings,'building');
  const stats={sections:0,junctions:0,maskedWater:0,maskedBuildings:0,clippingErrors:0,markingsSkipped:0};
  const seen=new Set();
  const sections=features.filter(road=>{
    if(road.tunnel) return false;
    const key=`${road.layer??0}:${road.segment.map(pointKey).sort().join('|')}`;
    if(seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(road=>section(road,isWater?(road.kind==='river'?9:2.5):roadWidth(road))).filter(Boolean);
  for(const item of sections) {
    source.add([ringOf(item.rect(0,item.length,-item.width,item.width))],item);
    for(const point of [item.a,item.b]) {
      const key=pointKey(point);
      if(!nodes.has(key)) nodes.set(key,[]);
      nodes.get(key).push(item);
    }
  }
  // Protect the divider even when the tile lacks an explicit carriageway width.
  for(const item of sections) {
    if(isWater||item.road.width||item.road.lanes||!limits.has(item.road.kind)||item.road.ramp) continue;
    const middle=item.at(item.length*.5), envelope=item.rect(0,item.length,-item.width,item.width);
    for(const {value:other} of source.near(envelope)) {
      if(other===item||other.road.kind!==item.road.kind||other.road.ramp||Math.abs(item.u[0]*other.u[0]+item.u[1]*other.u[1])<.96) continue;
      const dx=middle[0]-other.a[0],dy=middle[1]-other.a[1];
      const station=dx*other.u[0]+dy*other.u[1], separation=Math.abs(dx*other.u[1]-dy*other.u[0]);
      if(station<=.1||station>=other.length-.1||separation<2.5||separation>=item.width) continue;
      item.width=Math.min(item.width,separation-.46);
    }
  }
  const priority=['motorway','trunk','primary','secondary','tertiary','minor','service','track','path'];
  const order=item=>{const index=priority.indexOf(item.road.kind);return index<0?priority.length:index;};
  sections.sort((a,b)=>order(a)-order(b)||b.width-a.width);
  const clipError=()=>stats.clippingErrors++;
  function patch(polygon,road) {
    const blocked=blockers.classify(polygon,value=>value==='building'||!road?.ford);
    const blockedBy=kind=>blocked.coverage.some(({value})=>value===kind)||
      blocked.crossings.some(({value,rings})=>value===kind&&containsPoint(polygon[0],rings));
    if(blockedBy('water')) stats.maskedWater++;
    if(blockedBy('building')) stats.maskedBuildings++;
    if(blocked.coverage.length) return [];
    const previous=occupied.classify(polygon);
    if(previous.coverage.length) return [];
    const rings=[ringOf(polygon)];
    const output=difference(rings,[...blocked.crossings,...previous.crossings].map(item=>item.rings),clipError);
    for(const tile of output) occupied.add(tile,road);
    return output;
  }
  for(const item of sections) {
    item.half=item.width*.5;
    item.patches=patch(item.rect(0,item.length,-item.half,item.half),item.road);
  }
  const junctions=[];
  for(const [key,group] of nodes) {
    if(group.length<2) continue;
    const main=group.reduce((a,b)=>a.width>=b.width?a:b);
    const point=pointKey(main.a)===key?main.a:main.b;
    const radius=main.half;
    const circle=Array.from({length:12},(_,i)=>[point[0]+Math.cos(i*Math.PI/6)*radius,point[1]+Math.sin(i*Math.PI/6)*radius]);
    // A straight continuation already has its full cap, and filling it would inflate the verge.
    const straight=group.length===2&&Math.abs(group[0].u[0]*group[1].u[0]+group[0].u[1]*group[1].u[1])>.998&&Math.abs(group[0].width-group[1].width)<.1;
    if(!straight) junctions.push({item:main,patches:patch(circle,main.road)});
    if(group.length>2) stats.junctions++;
  }
  stats.sections=sections.length;
  function occupies(points) {
    const {coverage,crossings}=occupied.classify(points);
    return coverage.length>0||crossings.some(({rings})=>points.some(point=>containsPoint(point,rings))||
      rings[0].some(point=>containsPoint(point,[ringOf(points)])));
  }
  return {sections,junctions,nodes,source,occupies,stats};
}

function draped(batch,rings,surface,offset,color) {
  triangles(rings,(a,b,c)=>surface.drape([a,b,c],(p,q,r)=>{
    batch.triangle(...[p,q,r].map(point=>vertex(point,surface.sample(point)+offset)),color);
  }));
}

export function ribbonSurface(features,surface,batch,colors,water,seaLevel,layout) {
  layout??=prepareRoadLayout(features,{isWater:water});
  function emit(item,patches) {
    for(const rings of patches) draped(batch,rings,surface,water?.17:.32,water?colors.water:item.width<3.5?colors.walk:colors.road);
  }
  for(const item of layout.sections) emit(item,item.patches);
  for(const joint of layout.junctions) emit(joint.item,joint.patches);
}

export function roadDetails(features,surface,batch,extra,layout=prepareRoadLayout(features)) {
  let remaining=extra?26000:12500;
  const junctionMargin=(point,item)=>{
    const group=layout.nodes.get(pointKey(point));
    if(group.length>2||item.road.ramp) return Math.max(...group.map(other=>other.width))*.8;
    if(group.length===2&&Math.abs(group[0].u[0]*group[1].u[0]+group[0].u[1]*group[1].u[1])<.86) return item.width*.34;
    return group.length===2?0:.12;
  };
  for(const item of layout.sections) {
    if(remaining<=0) break;
    const {road,half,length,rect,a,b,u}=item;
    if(!limits.has(road.kind)||road.ramp||!item.patches.length) continue;
    const start=junctionMargin(a,item),end=length-junctionMargin(b,item);
    if(end-start<1.25) continue;
    function strip(from,to,left,right,color,offset) {
      if(remaining<=0||to-from<=.04) return;
      const shape=rect(from,to,left,right), outline=[ringOf(shape)];
      const crossing=layout.source.near(shape).filter(({value:other})=>other!==item&&
        Math.abs(other.u[0]*u[0]+other.u[1]*u[1])<.94);
      const excluded=crossing.map(({value:other})=>[ringOf(other.rect(-.15,other.length+.15,-other.half,other.half))]);
      for(const piece of difference(outline,excluded,()=>layout.stats.markingsSkipped++)) {
        const points=piece[0].slice(0,-1);
        const center=points.reduce(([x,n],p)=>[x+p[0]/points.length,n+p[1]/points.length],[0,0]);
        if(containsPoint(center,piece)&&item.patches.some(asphalt=>containsPoint(center,asphalt))) {
          let safe=true;
          for(const p of points) {
            const inner=[p[0]+(center[0]-p[0])*.00001,p[1]+(center[1]-p[1])*.00001];
            if(!item.patches.some(asphalt=>containsPoint(inner,asphalt))) {safe=false;break;}
          }
          if(!safe) continue;
          draped(batch,piece,surface,offset,color);
          remaining--;
        }
      }
    }
    for(const sign of [-1,1]) {
      strip(start,end,(half-.27)*sign,(half-.11)*sign,paint,.365);
      if(extra&&road.kind!=='motorway') strip(start,end,(half-.1)*sign,(half-.015)*sign,curb,.40);
    }
    const lanes=clamp(Math.round(road.lanes??(road.oneway&&item.width<6.7?1:item.width>11?4:item.width>8?3:2)),1,12);
    const phase=((a[0]*u[0]+a[1]*u[1])%9+9)%9;
    for(let lane=1;lane<lanes;lane++) {
      const offset=(lane/lanes-.5)*(item.width-.55);
      for(let s=-phase;s<end;s+=9) strip(Math.max(start,s),Math.min(s+3.6,end),offset-.07,offset+.07,paint,.368);
    }
  }
}
