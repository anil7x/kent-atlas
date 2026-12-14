import {ShapeUtils,Vector2} from 'three';
import polygonClipping from 'polygon-clipping';
import {containsPoint} from './geo.js';

const extent=points=>points.reduce(([w,s,e,n],[x,y])=>[
  Math.min(w,x),Math.min(s,y),Math.max(e,x),Math.max(n,y)
],[Infinity,Infinity,-Infinity,-Infinity]);
const cross=([ax,ay],[bx,by])=>ax*by-ay*bx;
const vector=(a,b)=>[b[0]-a[0],b[1]-a[1]];
const close=ring=>[...ring,ring[0]];

export function bridgeClearance(buildings,step=96) {
  const bins=new Map();
  function visit([w,s,e,n], fn) {
    for(let x=Math.floor(w/step);x<=Math.floor(e/step);x++) for(let y=Math.floor(s/step);y<=Math.floor(n/step);y++) fn(`${x}:${y}`);
  }

  for(const {rings,base,roof} of buildings) {
    const item={rings,base,roof,box:extent(rings[0])};
    visit(item.box,key=>{
      if(!bins.has(key)) bins.set(key,[]);
      bins.get(key).push(item);
    });
  }

  function nearby(points, low, high) {
    const box=extent(points), [w,s,e,n]=box, result=new Set();
    visit(box,key=>{
      for(const item of bins.get(key)??[]) {
        const [a,b,c,d]=item.box;
        if(item.base<high && item.roof>low && a<=e && c>=w && b<=n && d>=s) result.add(item);
      }
    });
    return result;
  }

  function patches(polygon, low, high, emit) {
    const obstructions=nearby(polygon,low,high);
    if(!obstructions.size) {emit(polygon);return;}
    let clipped;
    try {
      clipped=polygonClipping.difference([close(polygon)],...[...obstructions].map(item=>item.rings));
    } catch {
      // Quantized source footprints can contain invalid rings. Never draw through an unresolved solid.
      return;
    }
    for(const [outer,...holes] of clipped) {
      const loop=ring=>ring.slice(0,-1).map(p=>new Vector2(...p));
      const boundary=loop(outer), inner=holes.map(loop), points=[boundary,...inner].flat();
      for(const indices of ShapeUtils.triangulateShape(boundary,inner)) {
        emit(indices.map(i=>[points[i].x,points[i].y]));
      }
    }
  }

  function line(a,b,y0,y1,high,below=0) {
    const buildings=nearby([a,b],Math.min(y0,y1)-below,Math.max(y0,y1)+high);
    if(!buildings.size) return [[0,1]];
    const d=vector(a,b), heights=y1-y0;
    const cuts=[0,1];
    for(const item of buildings) {
      for(const ring of item.rings) for(let i=1;i<ring.length;i++) {
        const p=ring[i-1], q=ring[i], edge=vector(p,q), delta=vector(a,p);
        const divisor=cross(d,edge);
        if(Math.abs(divisor)<1e-9) continue;
        const t=cross(delta,edge)/divisor, u=cross(delta,d)/divisor;
        if(t>0&&t<1&&u>=0&&u<=1) cuts.push(t);
      }
      if(Math.abs(heights)>1e-9) for(const elevation of [item.base-high,item.roof+below]) {
        const t=(elevation-y0)/heights;
        if(t>0&&t<1) cuts.push(t);
      }
    }
    cuts.sort((a,b)=>a-b);
    const spans=[];
    for(let i=1;i<cuts.length;i++) {
      const lo=cuts[i-1],hi=cuts[i], t=(lo+hi)*.5;
      if(hi-lo<1e-7) continue;
      const h=y0+heights*t,p=[a[0]+d[0]*t,a[1]+d[1]*t];
      if(![...buildings].some(item=>h+high>item.base&&h-below<item.roof&&containsPoint(p,item.rings))) spans.push([lo,hi]);
    }
    return spans;
  }

  function occupied(points,low,high) {
    return [...nearby(points,low,high)].some(item=>points.some(p=>containsPoint(p,item.rings)));
  }

  function obstructions(polygon,low,high) {
    return [...nearby(polygon,low,high)].filter(item=>{
      try {return polygonClipping.intersection([close(polygon)],item.rings).length>0;}
      catch {return true;}
    });
  }
  return {patches,line,occupied,obstructions};
}
