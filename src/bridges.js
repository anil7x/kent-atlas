import * as T from 'three';
import {clipSegment,containsPoint,frame} from './geo.js';
import {clamp,vertex} from './terrain.js';
import {bridgeClearance} from './bridgeClearance.js';
import {difference,extent,footprintIndex,ringOf,triangles} from './footprints.js';
import {roadWidth} from './roads.js';

// Geographic tower centres from OSM. Clearance, tower height and deck width follow the bridge profiles.
const crossings=[
  {towers:[[29.030271,41.049452],[29.03821,41.041801]], approaches:[218,262], clearance:64,tower:165,width:33.4},
  {towers:[[29.054947,41.091],[29.067853,41.091602]], approaches:[52,41], clearance:64,tower:165,width:39},
];
const steel=new T.Color('#a8b3bd'), concrete=new T.Color('#b9b9ae'), cableColor=new T.Color('#7e8e9c');
const asphalt=new T.Color('#525a60'), paint=new T.Color('#dbe1dd'), barrier=new T.Color('#aeb9bc');
const lerp=(a,b,t)=>a+(b-a)*t;
const mixPoint=(a,b,t)=>[lerp(a[0],b[0],t),lerp(a[1],b[1],t)];
const smooth=t=>t*t*(3-2*t);
const MAX_APPROACH_GRADE=.14;

function basis(a,b) {
  const length=Math.hypot(b[0]-a[0],b[1]-a[1]);
  const u=[(b[0]-a[0])/length,(b[1]-a[1])/length], v=[-u[1],u[0]];
  return {length,u,at:(s,offset=0)=>[a[0]+s*u[0]+offset*v[0],a[1]+s*u[1]+offset*v[1]],
    axes:p=>[(p[0]-a[0])*u[0]+(p[1]-a[1])*u[1],(p[0]-a[0])*v[0]+(p[1]-a[1])*v[1]]};
}

function clippedLine(a,b,bounds) {
  const delta=[b[0]-a[0],b[1]-a[1]],length2=delta[0]**2+delta[1]**2;
  if(length2<1e-10) return a[0]>=bounds[0]&&a[0]<=bounds[2]&&a[1]>=bounds[1]&&a[1]<=bounds[3] ? [0,1] : null;
  const clipped=clipSegment(a,b,bounds);
  return clipped?.map(p=>clamp(((p[0]-a[0])*delta[0]+(p[1]-a[1])*delta[1])/length2,0,1));
}

function prism(batch,foot,low,high,color) {
  if(high<=low+.03) return;
  for(let i=0;i<4;i++) {
    const p=foot[i],q=foot[(i+1)%4];
    batch.quad(vertex(p,low),vertex(q,low),vertex(q,high),vertex(p,high),color);
  }
  batch.quad(...foot.map(p=>vertex(p,high)),color);
}

function beam(batch,start,end,radius,bounds,color,sides=4) {
  const a=[start.x,-start.z], b=[end.x,-end.z];
  const interval=clippedLine(a,b,[bounds[0]+radius,bounds[1]+radius,bounds[2]-radius,bounds[3]-radius]);
  if(!interval) return;
  const [i,j]=interval;
  const p=start.clone().lerp(end,i), q=start.clone().lerp(end,j);
  const axis=q.clone().sub(p);
  if(axis.lengthSq()<.00001) return;
  axis.normalize();
  const u=axis.clone().cross(Math.abs(axis.y)>.9?new T.Vector3(1,0,0):new T.Vector3(0,1,0)).normalize();
  const v=axis.clone().cross(u);
  const ring=Array.from({length:sides},(_,k)=>{
    const phi=k*2*Math.PI/sides;
    return u.clone().multiplyScalar(Math.cos(phi)*radius).addScaledVector(v,Math.sin(phi)*radius);
  });
  for(let k=0;k<sides;k++) {
    const next=ring[(k+1)%sides], curr=ring[k];
    batch.quad(p.clone().add(curr).toArray(),p.clone().add(next).toArray(),q.clone().add(next).toArray(),q.clone().add(curr).toArray(),color);
  }
}

export function bridgePlan(data,surface,waterLevel=()=>undefined) {
  const {width,depth}=data, bounds=[-width/2,-depth/2,width/2,depth/2];
  const geo=data.bounds&&frame(data.bounds), sea=-data.terrain.min;
  const plans=(geo?crossings:[]).map(profile=>{
    const axis=basis(...profile.towers.map(geo.xy));
    const x0=-profile.approaches[0], x1=axis.length+profile.approaches[1];
    const crown=sea+profile.clearance+3.3;
    const start=surface.sample(axis.at(x0))+.32, end=surface.sample(axis.at(x1))+.32;
    const height=s=>s<0?lerp(start,crown,smooth(clamp((s-x0)/-x0,0,1))):s>axis.length
      ?lerp(crown,end,smooth(clamp((s-axis.length)/(x1-axis.length),0,1)))
      :crown+1.2*Math.sin(Math.PI*s/axis.length)**2;
    return {...profile,...axis,x0,x1,height};
  });
  const active=new Set(), roads=[], generic=[], tunnels=[], supports=[];
  for(const road of data.features.roads) {
    if(road.tunnel) {tunnels.push(road);continue;}
    if(!road.bridge) {roads.push(road);continue;}
    const [p,q]=road.segment;
    const known=['motorway','trunk','primary'].includes(road.kind)&&plans.find(candidate=>{
      const [a,b]=candidate.axes(p),[x,y]=candidate.axes(q);
      return Math.min(a,x)<candidate.x1&&Math.max(a,x)>candidate.x0&&Math.max(Math.abs(b),Math.abs(y))<candidate.width*.84
        && Math.abs(x-a)>.88*Math.hypot(x-a,y-b);
    });
    if(!known) {generic.push(road);continue;}
    active.add(known);
    const pX=known.axes(p)[0],qX=known.axes(q)[0];
    for(const [cut,sign] of [[known.x0,-1],[known.x1,1]]) {
      const t=(cut-pX)/(qX-pX);
      if(t<=0||t>=1) continue;
      const joint=mixPoint(p,q,t);
      generic.push({...road,segment:(pX-cut)*sign>0?[p,joint]:[joint,q]});
    }
  }
  const bridgeIndex=transportIndex(generic,Math.max(80,width/95,depth/95));
  const buildings=data.features.buildings.filter(feature=>{
    const ring=feature.rings[0].slice(0,-1);
    const center=ring.reduce(([x,y],[a,b])=>[x+a/ring.length,y+b/ring.length],[0,0]);
    for(const known of feature.height>=48?plans:[]) {
      const [x,y]=known.axes(center);
      if (Math.min(Math.abs(x),Math.abs(x-known.length))<15 && Math.abs(y)<known.width*.76) {
        active.add(known);
        return false;
      }
    }
    const [w,s,e,n]=extent(ring);
    const explicitlyMapped=feature.structure==='bridge'||feature.structure==='pier';
    const overWater=waterLevel(center)!==undefined;
    const narrowPylon=overWater&&feature.height>=18&&Math.min(e-w,n-s)<21&&Math.max(e-w,n-s)<90;
    if(explicitlyMapped||narrowPylon) {
      const road=bridgeIndex.near([[w-1,s-1],[e+1,n+1]])
        .map(({value})=>value).find(road=>{
          const crossing=clipSegment(...road.segment,[w,s,e,n]);
          return crossing&&containsPoint(mixPoint(...crossing,.5),feature.rings);
        });
      if(road) {
        supports.push({center,road,source:feature,mode:explicitlyMapped?'mapped':'inferred'});
        return false;
      }
    }
    return true;
  });
  return {bounds,sea,plans:[...active],roads,generic,tunnels,buildings,supports,waterLevel,
    qa:{profiles:0,proxies:supports.length,inferred:supports.filter(item=>item.mode==='inferred').length,conflicts:0,examples:[]}};
}

function transportIndex(roads,step) {
  const index=footprintIndex(step);
  for(const road of roads) {
    const [w,s,e,n]=extent(road.segment), r=roadWidth(road)/2;
    index.add([[[w-r,s-r],[e+r,s-r],[e+r,n+r],[w-r,n+r],[w-r,s-r]]],road);
  }
  return index;
}

function deckStrip(batch,layout,surface,start,end,half,thickness,height,color,clearance,claim) {
  const polygon=[layout.at(start,-half),layout.at(end,-half),layout.at(end,half),layout.at(start,half)];
  const point=p=>vertex(p,height(layout.axes(p)[0]));
  // The terrain grid clips the deck footprint at selection edges. Its deck elevations are independent of the terrain.
  const low=Math.min(height(start),height(end))-thickness, high=Math.max(height(start),height(end))+.1;
  const write=patch=>surface.drape(patch,(a,b,c)=>{
    batch.triangle(point(a),point(b),point(c),color);
    const base=p=>{const [x,y,z]=point(p);return [x,y-thickness,z];};
    batch.triangle(base(a),base(c),base(b),steel);
  });
  clearance.patches(polygon,low,high,patch=>{
    if(!claim) {write(patch);return;}
    for(const rings of claim(patch)) triangles(rings,(...triangle)=>write(triangle));
  });
  for(const [p,q] of [[polygon[0],polygon[1]],[polygon[2],polygon[3]]]) {
    const interval=clippedLine(p,q,layout.bounds);
    if(!interval) continue;
    const left=mixPoint(p,q,interval[0]),right=mixPoint(p,q,interval[1]);
    for(const [i,j] of clearance.line(left,right,point(left)[1],point(right)[1],.05,thickness)) {
      const a=point(mixPoint(left,right,i)),b=point(mixPoint(left,right,j));
      batch.quad(a,b,[b[0],b[1]-thickness,b[2]],[a[0],a[1]-thickness,a[2]],steel);
    }
  }
}

function knownBridge(known,plan,surface,quality,deck,structure,hardware,clearance) {
  const {x0,x1,length,width,height,tower}=known, bounds=plan.bounds;
  const layout={...known,bounds};
  const detail=quality.bridgeDetail, half=width/2;
  const world=(s,l,h)=>new T.Vector3(...vertex(known.at(s,l),h));
  const sections=Math.ceil((x1-x0)/(detail===0?85:detail>2?16:29));
  const stride=(x1-x0)/sections;
  const border=(a,b,l,z,width,color,sides)=>beam(hardware,world(a,l,z(a)),world(b,l,z(b)),width,bounds,color,sides);
  for(let i=0;i<sections;i++) {
    const a=x0+i*stride,b=x0+(i+1)*stride;
    deckStrip(deck,layout,surface,a,b,half,2.8,height,asphalt,clearance);
    if(detail<1) continue;
    for(const l of [-half+.5,half-.5]) {
      border(a,b,l,x=>height(x)+.6,.31,barrier,detail>=3?6:4);
      if(detail>=3) border(a,b,l,x=>height(x)+1.22,.1,steel,6);
    }
    border(a,b,0,x=>height(x)+.23,.34,steel,4);
    if(detail>=3) for(const l of [-width/3,-width/6,width/6,width/3]) {
      for(let s=a;s<b-1;s+=9) border(s,Math.min(s+4.4,b),l,x=>height(x)+.065,.075,paint,4);
    }
  }
  const offset=half+2.0;
  for(const station of [0,length]) {
    const feet=side=>[known.at(station-3.3,side-2.75),known.at(station+3.3,side-2.75),known.at(station+3.3,side+2.75),known.at(station-3.3,side+2.75)];
    for(const l of [-offset,offset]) {
      const shape=feet(l);
      if(!shape.every(([x,y])=>x>=bounds[0]&&x<=bounds[2]&&y>=bounds[1]&&y<=bounds[3])) continue;
      const foot=Math.min(...shape.map(surface.sample))-.3;
      prism(structure,shape,foot,plan.sea+tower,steel);
      if(detail>=2) {
        const base=known.at(station,l);
        const footprint=shape.map(p=>mixPoint(base,p,1.16));
        prism(structure,footprint,foot,foot+Math.min(6,Math.max(2,height(station)-foot)),concrete);
      }
    }
    const crown=plan.sea+tower-4;
    for(const elevation of [height(station)-3.5,crown]) {
      beam(structure,world(station,-offset,elevation),world(station,offset,elevation),2.2,bounds,steel,4);
    }
  }
  if(detail<2) return;
  const cable=s=>s<0?lerp(height(x0)+2,plan.sea+tower-2,((s-x0)/-x0)**2):s>length
    ?lerp(height(x1)+2,plan.sea+tower-2,((x1-s)/(x1-length))**2)
    :lerp(height(length/2)+8,plan.sea+tower-2,(2*s/length-1)**2);
  const jump=detail>=3?14:28;
  for(const l of [-offset,offset]) {
    const stations=[x0,0,length,x1];
    for(let part=1;part<stations.length;part++) {
      const a=stations[part-1], b=stations[part], count=Math.ceil((b-a)/jump);
      for(let j=0;j<count;j++) {
        const s=lerp(a,b,j/count), next=lerp(a,b,(j+1)/count);
        border(s,next,l,cable,.56,cableColor,detail>=3?8:5);
        if ((part===2||detail>=3)&&j>0&&cable(s)>height(s)+1) {
          beam(hardware,world(s,Math.sign(l)*(half-.6),height(s)),world(s,l,cable(s)),detail>=3?.145:.21,bounds,cableColor,5);
        }
      }
    }
  }
}

function gradeNetwork(nodes,plan,surface) {
  const {sea,bounds}=plan;
  const banks=node=>{
    const point=node.point;
    for(const known of plan.plans) {
      const [x,y]=known.axes(point);
      if(Math.abs(y)<known.width && Math.min(Math.abs(x-known.x0),Math.abs(x-known.x1))<1) return known.height(x);
    }
    const ground=surface.sample(point),[x,y]=point;
    const cut=Math.min(x-bounds[0],bounds[2]-x,y-bounds[1],bounds[3]-y)<.21;
    const wet=plan.waterLevel(point);
    if(wet!==undefined) return wet+(cut?3.2:2.1)+node.lift;
    return cut&&ground<sea+.5 ? sea+3.2+node.lift : ground+.32;
  };
  const visited=new Set();
  const far=(list,first)=>list.reduce((out,n)=>Math.hypot(n.point[0]-first.point[0],n.point[1]-first.point[1])>
    Math.hypot(out.point[0]-first.point[0],out.point[1]-first.point[1])?n:out,first);

  for(const start of nodes.values()) {
    if(visited.has(start)) continue;
    const component=[start];
    visited.add(start);
    for(let i=0;i<component.length;i++) for(const other of component[i].links) {
      if(!visited.has(other)) {visited.add(other);component.push(other);}
    }
    const termini=component.filter(node=>node.links.size<2);
    const candidates=termini.length>1?termini:component;
    const end=far(candidates,far(candidates,candidates[0]));
    const opposite=far(candidates,end);
    const span=Math.hypot(end.point[0]-opposite.point[0],end.point[1]-opposite.point[1]);
    if(span<.15) {
      for(const node of component) node.y=banks(node);
      continue;
    }
    const geometry=basis(end.point,opposite.point), low=banks(end), high=banks(opposite);
    const rise=Math.min(2.8,span*.012);
    for(const node of component) {
      const t=clamp(geometry.axes(node.point)[0]/span,0,1);
      node.y=node.links.size<2?banks(node):Math.max(banks(node),lerp(low,high,t)+(rise+node.lift)*Math.sin(Math.PI*t)**2);
    }
  }
}

function harborPylons(layout,half,height,surface,structure,hardware,detail) {
  const span=layout.length, rise=clamp(span*.105,12,68);
  for(const frac of [.28,.72]) {
    const station=span*frac, top=height(station)+rise, r=clamp(rise*.035,.65,2.1);
    for(const sign of [-1,1]) {
      const lateral=sign*(half+r*.85);
      const foot=[layout.at(station-r,lateral-r),layout.at(station+r,lateral-r),
        layout.at(station+r,lateral+r),layout.at(station-r,lateral+r)];
      prism(structure,foot,Math.min(...foot.map(surface.sample))-.55,top,concrete);
      const anchor=new T.Vector3(...vertex(layout.at(station,lateral),top-.5));
      const stays=detail>1?5:2;
      for(const side of [-1,1]) for(let i=1;i<=stays;i++) {
        const s=station+side*span*.21*i/stays;
        const end=new T.Vector3(...vertex(layout.at(s,sign*(half-.22)),height(s)+.35));
        beam(hardware,anchor,end,clamp(span*.00085,.14,.48),layout.bounds,cableColor);
      }
    }
    beam(structure,new T.Vector3(...vertex(layout.at(station,-half-r*.85),top-1)),
      new T.Vector3(...vertex(layout.at(station,half+r*.85),top-1)),r*.8,layout.bounds,steel);
  }
}

function genericBridges(plan,surface,quality,deck,structure,hardware,clearance) {
  const {generic,bounds}=plan;
  const level=road=>Math.max(1,road.layer||1);
  const key=(p,road)=>`${level(road)}:${p.map(n=>Math.round(n*5)).join(',')}`;
  const nodes=new Map();
  const roadHalf=road=>roadWidth(road)/2;
  const step=Math.max(80,(bounds[2]-bounds[0])/95,(bounds[3]-bounds[1])/95);
  const ground=transportIndex(plan.roads,step), otherBridges=transportIndex(generic,step), profiles=new Map();
  const deckOwnership=footprintIndex(step);
  plan.deckOccupies=points=>deckOwnership.near(points).some(({rings})=>points.some(point=>containsPoint(point,rings)));
  function claim(polygon,road,height) {
    const rings=[ringOf(polygon)], grade=level(road);
    const previous=deckOwnership.near(polygon).filter(({value})=>value.grade===grade&&value.road!==road&&Math.abs(value.height-height)<.55);
    const patches=difference(rings,previous.map(item=>item.rings),()=>{plan.qa.clippingErrors=(plan.qa.clippingErrors??0)+1;});
    for(const patch of patches) deckOwnership.add(patch,{grade,road,height});
    return patches;
  }
  function nodeAt(point,road) {
    const id=key(point,road);
    if(!nodes.has(id)) nodes.set(id,{point,links:new Set(),half:0,lift:Math.min(18,(level(road)-1)*5.7),representative:road});
    return nodes.get(id);
  }
  for(const road of generic) {
    const [a,b]=road.segment.map(point=>nodeAt(point,road));
    if(a===b) continue;
    a.links.add(b);b.links.add(a);
    a.half=Math.max(a.half,roadHalf(road)); b.half=Math.max(b.half,roadHalf(road));
  }
  gradeNetwork(nodes,plan,surface);
  function reference(road,station) {
    const [a,b]=road.segment.map(point=>nodeAt(point,road));
    return lerp(a.y,b.y,station);
  }
  for(const road of [...generic].sort((a,b)=>level(a)-level(b))) {
    const [a,b]=road.segment;
    if(Math.hypot(b[0]-a[0],b[1]-a[1])<.15) continue;
    const layout={...basis(a,b),bounds};
    const cableStayed=road.harborSpan&&layout.length>100&&layout.length<1500;
    const half=roadHalf(road);
    const start=nodeAt(a,road),end=nodeAt(b,road);
    const footprint=[layout.at(0,-half),layout.at(layout.length,-half),layout.at(layout.length,half),layout.at(0,half)];
    const roadCrossings=[...ground.near(footprint),...otherBridges.near(footprint)]
      .map(({value})=>value).filter(candidate=>candidate!==road&&(!candidate.bridge||level(candidate)<level(road)));
    const constraints=[];
    for(const candidate of roadCrossings) {
      const [p,q]=candidate.segment.map(layout.axes);
      if(p[1]*q[1]>0||Math.abs(p[1]-q[1])<.05) continue;
      const t=p[1]/(p[1]-q[1]), station=lerp(p[0],q[0],t);
      if(station<1||station>layout.length-1) continue;
      const [c,d]=candidate.segment;
      if([c,d].some(point=>[a,b].some(end=>Math.hypot(point[0]-end[0],point[1]-end[1])<.2))) continue;
      const low=candidate.bridge?(profiles.get(candidate)?.(Math.hypot(d[0]-c[0],d[1]-c[1])*t)??reference(candidate,t))
        :surface.sample(layout.at(station))+.32;
      const [ux,uy]=[q[0]-p[0],q[1]-p[1]];
      const radius=clamp(roadWidth(candidate)*.5*Math.hypot(ux,uy)/Math.abs(uy),1,20);
      constraints.push({station,target:low+5.55,radius});
    }
    for(const building of clearance.obstructions(footprint,Math.min(start.y,end.y)-.65,Math.max(start.y,end.y)+6)) {
      const stations=building.rings[0].map(p=>layout.axes(p)[0]);
      const from=clamp(Math.min(...stations),0,layout.length), to=clamp(Math.max(...stations),0,layout.length);
      const target=building.roof+1.05;
      if(building.base>Math.max(start.y,end.y)+4.5||target>Math.min(start.y+from*.11,end.y+(layout.length-to)*.11)) continue;
      constraints.push({station:from,target},{station:to,target});
      plan.qa.gradeRepairs=(plan.qa.gradeRepairs??0)+1;
    }
    const achievable=station=>Math.min(start.y+station*MAX_APPROACH_GRADE,end.y+(layout.length-station)*MAX_APPROACH_GRADE);
    const withheld=[];
    for(const {station,target,radius} of constraints) if(radius&&target>achievable(station)+.05) {
      plan.qa.gradeConflicts=(plan.qa.gradeConflicts??0)+1;
      plan.qa.gradeExamples??=[];
      if(plan.qa.gradeExamples.length<12) plan.qa.gradeExamples.push(layout.at(station));
      // Retain the approach and record a gap when drawing a shared grade would hit the road below.
      const centre=surface.sample(layout.at(station));
      if(achievable(station)<centre+1.05) withheld.push([Math.max(0,station-radius),Math.min(layout.length,station+radius)]);
    }
    const sections=Math.max(1,Math.ceil(layout.length/(quality.bridgeDetail>=2?8:14)));
    const stations=[...new Set([...Array.from({length:sections+1},(_,i)=>layout.length*i/sections),...constraints.map(item=>item.station),...withheld.flat()])].sort((a,b)=>a-b);
    const heights=stations.map(station=>{
      const t=station/layout.length;
      let h=reference(road,t);
      if(cableStayed) h+=Math.min(22,layout.length*.027)*Math.sin(Math.PI*t)**2;
      if(t>0&&t<1) {
        const land=Math.max(...[-half*.92,0,half*.92].map(offset=>surface.sample(layout.at(station,offset))));
        const wet=plan.waterLevel(layout.at(station));
        const endpointAllowance=Math.min(station,layout.length-station)*.14;
        h=Math.max(h,Math.min(Math.max(land+.72,(wet??-Infinity)+2.1),h+endpointAllowance));
        for(const {station:s,target} of constraints) h=Math.max(h,Math.min(achievable(station),target-Math.abs(s-station)*MAX_APPROACH_GRADE));
      }
      if(t===0||t===1) {
        const endpoint=t===0?start:end;
        if(endpoint.links.size>1) h=Math.max(h,endpoint.y);
      }
      return h;
    });
    const height=s=>{
      let i=1;
      while(i<stations.length-1&&stations[i]<s) i++;
      return lerp(heights[i-1],heights[i],clamp((s-stations[i-1])/(stations[i]-stations[i-1]),0,1));
    };
    profiles.set(road,height);
    plan.qa.profiles++;
    for(let i=1;i<stations.length;i++) {
      const a=stations[i-1],b=stations[i];
      if(b-a<.001||withheld.some(([from,to])=>(a+b)*.5>from&&(a+b)*.5<to)) continue;
      const sectionFoot=[layout.at(a,-half),layout.at(b,-half),layout.at(b,half),layout.at(a,half)];
      const crossings=clearance.obstructions(sectionFoot,Math.min(height(a),height(b))-.65,Math.max(height(a),height(b))+3.5);
      if(crossings.length) {
        plan.qa.conflicts++;
        if(plan.qa.examples.length<12) plan.qa.examples.push(layout.at((a+b)/2));
      }
      deckStrip(deck,layout,surface,a,b,half,.65,height,asphalt,clearance,patch=>claim(patch,road,height((a+b)/2)));
      if(quality.bridgeDetail>=1) for(const l of [-half+.12,half-.12]) {
        const p=layout.at(a,l),q=layout.at(b,l),lo=height(a)+.7,hi=height(b)+.7;
        const middle=mixPoint(p,q,.5), y=height((a+b)/2);
        const edge=deckOwnership.near([[middle[0]-.015,middle[1]-.015],[middle[0]+.015,middle[1]+.015]]);
        if(edge.some(({rings,value})=>value.road!==road&&value.grade===level(road)&&Math.abs(value.height-y)<.55&&containsPoint(middle,rings))) continue;
        for(const [i,j] of clearance.line(p,q,lo,hi,.14,.14)) {
          beam(hardware,new T.Vector3(...vertex(mixPoint(p,q,i),lerp(lo,hi,i))),
            new T.Vector3(...vertex(mixPoint(p,q,j),lerp(lo,hi,j))),.14,bounds,barrier,4);
        }
      }
    }
    if(cableStayed) harborPylons(layout,half,height,surface,structure,hardware,quality.bridgeDetail);
    else if(quality.bridgeDetail>=1) for(let s=27;s<layout.length-20;s+=43) {
      const p=layout.at(s),w=half>4?.94:.55;
      if(p[0]-w<bounds[0]||p[0]+w>bounds[2]||p[1]-w<bounds[1]||p[1]+w>bounds[3]) continue;
      const corners=[[p[0]-w,p[1]-w],[p[0]+w,p[1]-w],[p[0]+w,p[1]+w],[p[0]-w,p[1]+w]];
      const bottom=surface.sample(p)-.25,top=height(s)-.34;
      if(!ground.near(corners).length&&!clearance.occupied([p,...corners],bottom,top)) prism(structure,corners,bottom,top,concrete);
    }
  }
  for(const {center,road,source} of plan.supports) {
    const layout=basis(...road.segment), station=clamp(layout.axes(center)[0],0,layout.length);
    const height=profiles.get(road)?.(station);
    if(height===undefined) continue;
    const half=roadHalf(road), radius=Math.min(2.7,Math.max(.85,roadWidth(road)*.14));
    const tower=source.height>=18, top=tower?Math.max(height+5.8,surface.sample(center)+source.height):height-.65;
    for(const direction of [-1,1]) {
      const offset=(half+radius+.55)*direction;
      const points=[layout.at(station-radius,offset-radius),layout.at(station+radius,offset-radius),
        layout.at(station+radius,offset+radius),layout.at(station-radius,offset+radius)];
      const [w,s,e,n]=extent(points);
      if(w<bounds[0]||s<bounds[1]||e>bounds[2]||n>bounds[3]||ground.near(points).length) continue;
      const bottom=Math.min(...points.map(surface.sample))-.7;
      if(!clearance.obstructions(points,bottom,top).length) prism(structure,points,bottom,top,concrete);
    }
    if(tower&&quality.bridgeDetail>=1) {
      const low=height+5.3, left=layout.at(station,-half-radius-.55),right=layout.at(station,half+radius+.55);
      for(const [a,b] of clearance.line(left,right,low,low,1,.5)) {
        beam(structure,new T.Vector3(...vertex(mixPoint(left,right,a),low)),
          new T.Vector3(...vertex(mixPoint(left,right,b),low)),.56,bounds,steel);
      }
    }
  }
  for(const {point,links,half,y:z,representative} of nodes.values()) {
    if(links.size<2) continue;
    const polygon=Array.from({length:8},(_,i)=>[point[0]+Math.cos(i*Math.PI/4)*half,point[1]+Math.sin(i*Math.PI/4)*half]);
    clearance.patches(polygon,z-.65,z+.1,patch=>{
      for(const rings of claim(patch,{layer:level(representative)},z)) triangles(rings,(a,b,c)=>{
        surface.drape([a,b,c],(p,q,r)=>deck.triangle(vertex(p,z),vertex(q,z),vertex(r,z),asphalt));
      });
    });
  }
}

export function addBridges(plan,surface,profile,group,Batch,buildings) {
  const deck=new Batch(),structure=new Batch(),hardware=new Batch();
  const [west,south,east,north]=plan.bounds;
  const clearance=bridgeClearance(buildings,Math.max(96,(east-west)/95,(north-south)/95));
  for(const known of plan.plans) knownBridge(known,plan,surface,profile,deck,structure,hardware,clearance);
  genericBridges(plan,surface,profile,deck,structure,hardware,clearance);
  deck.add(group,'Bridge decks');
  structure.add(group,'Bridge towers and piers');
  hardware.add(group,'Bridge cables and rails',.72);
  return plan.plans.length+plan.generic.length;
}
