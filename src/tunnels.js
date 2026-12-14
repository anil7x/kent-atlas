import {Color} from 'three';
import {clamp,vertex} from './terrain.js';
import {roadWidth} from './roads.js';
import {difference,footprintIndex,ringOf} from './footprints.js';
import {containsPoint} from './geo.js';

const lining=new Color('#646e73'), asphalt=new Color('#444c50');
const pointKey=point=>point.map(v=>Math.round(v*20)).join(',');

function tunnelRuns(tunnels) {
  const nodes=new Map(), visited=new Set(), runs=[];
  const key=(road,point)=>`${road.layer??-1}:${pointKey(point)}`;
  for(const road of tunnels) for(const point of road.segment) {
    const id=key(road,point);
    if(!nodes.has(id)) nodes.set(id,[]);
    nodes.get(id).push(road);
  }
  // Tile splits along a straight alignment must not shorten the usable approach.
  for(const road of tunnels) {
    if(visited.has(road)) continue;
    visited.add(road);
    const points=[...road.segment];
    for(const head of [true,false]) {
      for(;;) {
        const endpoint=head?points[0]:points.at(-1), opposite=head?points.at(-1):points[0];
        const group=nodes.get(key(road,endpoint));
        const next=group.length===2?group.find(candidate=>!visited.has(candidate)):null;
        if(!next||Math.abs(roadWidth(road)-roadWidth(next))>.1) break;
        const target=next.segment.find(point=>pointKey(point)!==pointKey(endpoint));
        if(!target) break;
        const dx=target[0]-opposite[0],dy=target[1]-opposite[1],length=Math.hypot(dx,dy);
        if(length<.05||(target[0]-endpoint[0])*(endpoint[0]-opposite[0])+(target[1]-endpoint[1])*(endpoint[1]-opposite[1])<=0) break;
        if(points.some(p=>Math.abs((p[0]-opposite[0])*dy-(p[1]-opposite[1])*dx)/length>.32)) break;
        if(head) points.unshift(target);else points.push(target);
        visited.add(next);
      }
    }
    runs.push({...road,segment:[points[0],points.at(-1)]});
  }
  return runs;
}

export function prepareTunnelPortals(plan,surface,buildings,water,step) {
  const {tunnels,roads,bounds}=plan;
  const runs=tunnelRuns(tunnels);
  const portals=new Map(), ends=new Map(), surfaceEnds=new Map();
  const occupancy=footprintIndex(step), openings=footprintIndex(step);
  const [w,s,e,n]=bounds;
  for(const feature of [...buildings,...water]) occupancy.add(feature.rings,feature);
  for(const road of [...roads,...plan.generic]) {
    const [a,b]=road.segment, length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(length<.05) continue;
    const r=roadWidth(road)/2, x=-(b[1]-a[1])*r/length,y=(b[0]-a[0])*r/length;
    occupancy.add([ringOf([[a[0]+x,a[1]+y],[a[0]-x,a[1]-y],[b[0]-x,b[1]-y],[b[0]+x,b[1]+y]])],road);
    if(road.bridge) continue;
    for(const [i,p] of road.segment.entries()) {
      const key=pointKey(p);
      if(!surfaceEnds.has(key)) surfaceEnds.set(key,[]);
      surfaceEnds.get(key).push({road,target:road.segment[1-i]});
    }
  }
  for(const road of runs) for(const point of road.segment) {
    const key=pointKey(point);
    ends.set(key,{point,road,count:(ends.get(key)?.count??0)+1});
  }
  let clippingErrors=0;
  const termini=[];
  for(const [key,{point,road,count}] of ends) {
    if(count!==1||point[0]<w+.25||point[0]>e-.25||point[1]<s+.25||point[1]>n-.25) continue;
    termini.push({key,point});
    const connection=surfaceEnds.get(key);
    if(!connection?.length) continue;
    const other=road.segment.find(p=>pointKey(p)!==key);
    if(!other) continue;
    const length=Math.hypot(other[0]-point[0],other[1]-point[1]);
    const half=roadWidth(road)/2,height=clamp(half*.85,3.3,5.4),cover=2+Math.max(0,-(road.layer||-1)-1)*6;
    if(connection.length!==1||plan.waterLevel(point)!==undefined) continue;
    const [u,v]=[(other[0]-point[0])/length,(other[1]-point[1])/length];
    const target=connection[0].target;
    const approach=Math.hypot(target[0]-point[0],target[1]-point[1]);
    if((u*(point[0]-target[0])+v*(point[1]-target[1]))/approach<.94) continue;
    const at=(m,offset)=>[point[0]+m*u-offset*v,point[1]+m*v+offset*u];
    const mouth=surface.sample(point)+.32;
    const otherPortal=ends.get(pointKey(other))?.count===1&&surfaceEnds.has(pointKey(other));
    const available=length*(otherPortal ? .48 : .92);
    const stations=Array.from({length:Math.max(1,Math.ceil(Math.min(available,125)/4))},(_,i)=>Math.min(available,125,4*(i+1)));
    const floorAt=run=>Math.min(...[-half,0,half].map(offset=>surface.sample(at(run,offset))))-height-cover;
    const run=stations.find(m=>m>=9&&floorAt(m)<mouth-.25&&(mouth-floorAt(m))/m<=.13);
    if(!run) continue;
    const startWidth=roadWidth(connection[0].road)/2;
    const box=[at(0,-startWidth),at(run,-half),at(run,half),at(0,startWidth)];
    if(box.some(([x,y])=>x<w||x>e||y<s||y>n)) continue;
    const blockers=occupancy.near(box).filter(({value})=>value!==connection[0].road);
    const area=polygon=>Math.abs(polygon[0].slice(1).reduce((total,p,i)=>total+polygon[0][i][0]*p[1]-p[0]*polygon[0][i][1],0)/2);
    const rings=[ringOf(box)];
    if(difference(rings,blockers.map(item=>item.rings)).reduce((sum,part)=>sum+area(part),0)<area(rings)-.035) continue;
    const end=floorAt(run);
    const portal={run,startWidth,half,mouth,tail:end};
    openings.add(rings,portal);
    occupancy.add(rings,portal);
    portals.set(key,portal);
  }
  function cut(rings) {
    return difference(rings,openings.near(rings[0]).map(item=>item.rings),()=>clippingErrors++);
  }
  function contains([x,y]) {
    return openings.near([[x-.02,y-.02],[x+.02,y+.02]]).some(({rings})=>containsPoint([x,y],rings));
  }
  function stats() {
    const unresolved=termini.filter(({key})=>!portals.has(key));
    return {sections:tunnels.length,portals:portals.size,unresolvedPortals:unresolved.length,clippingErrors,
      portalExamples:unresolved.slice(0,12).map(({point})=>point)};
  }
  return {portals,cut,contains,stats,runs};
}

export function addTunnels(surface,group,Batch,design) {
  const floor=new Batch(),shell=new Batch(),retaining=new Batch();
  for(const road of design.runs) {
    const [a,b]=road.segment, dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
    if(length<.05) continue;
    const roadHalf=roadWidth(road)/2, height=clamp(roadHalf*.85,3.3,5.4);
    const cover=2+Math.max(0,-(road.layer||-1)-1)*6;
    const at=(t,offset)=>[a[0]+dx*t-dy/length*offset,a[1]+dy*t+dx/length*offset];
    const [start,end]=[a,b].map(point=>design.portals.get(pointKey(point)));
    const n=Math.ceil(length/8), stations=Array.from({length:n+1},(_,i)=>i/n);
    if(start) stations.push(start.run/length);
    if(end) stations.push(1-end.run/length);
    stations.sort((a,b)=>a-b);
    const profile=(t,portal)=>{
      if(portal) {
        const m=length*(portal===start?t:1-t), fraction=m/portal.run;
        const half=portal.startWidth+(portal.half-portal.startWidth)*fraction;
        const left=at(t,-half),right=at(t,half);
        const floor=portal.mouth+(portal.tail-portal.mouth)*fraction;
        return [vertex(left,floor),vertex(right,floor),vertex(left,Math.max(floor,surface.sample(left))),vertex(right,Math.max(floor,surface.sample(right)))];
      }
      const left=at(t,-roadHalf),right=at(t,roadHalf),middle=at(t,0);
      const roof=Math.min(surface.sample(left),surface.sample(middle),surface.sample(right))-cover;
      return [vertex(left,roof-height),vertex(right,roof-height),vertex(left,roof),vertex(right,roof)];
    };
    for(let i=1;i<stations.length;i++) {
      const t=stations[i],mid=(stations[i-1]+t)*.5;
      if(t-stations[i-1]<1e-9) continue;
      const open=start&&mid*length<start.run?start:end&&(1-mid)*length<end.run?end:null;
      const [l,r,u,v]=profile(stations[i-1],open), [nl,nr,nu,nv]=profile(t,open);
      floor.quad(l,r,nr,nl,asphalt);
      const walls=open?retaining:shell;
      walls.quad(l,nl,nu,u,lining);
      walls.quad(r,v,nv,nr,lining);
      if(!open) shell.quad(u,nu,nv,v,lining);
    }
    for(const [portal,direction] of [[start,1],[end,-1]]) if(portal) {
      const t=direction===1?portal.run/length:1-portal.run/length;
      const [,,lowLeft,lowRight]=profile(t,null), [,,topLeft,topRight]=profile(t,portal);
      retaining.quad(lowLeft,lowRight,topRight,topLeft,lining);
    }
  }
  floor.add(group,'Buried tunnel alignment');
  shell.add(group,'Buried tunnel shell');
  retaining.add(group,'Tunnel portal retaining walls');
  return design.stats();
}
