import {Color} from 'three';
import {clipSegment,containsPoint} from './geo.js';
import {extent,ringOf} from './footprints.js';
import {vertex} from './terrain.js';

const masonry=['#b9c0c3','#b2b8bd','#c4c7c5','#a8b2bb','#babdb9'].map(color=>new Color(color));
const concrete=new Color('#939ca1'), coping=new Color('#e6e5df');
const steel=new Color('#8b9a9f'), lid=new Color('#c6cdd0'), vent=new Color('#3e4b53');
const skylightGlass=new Color('#769ba7');
const solarCell=new Color('#30465d'),cellLine=new Color('#778794');
const octagon=Array.from({length:8},(_,i)=>[Math.cos(i*Math.PI/4),Math.sin(i*Math.PI/4)]);
const positions=[.5,.26,.74,.12,.88];

function localPoint([x,n],[u,v],along,across) {
  return [x+u*along-v*across,n+v*along+u*across];
}

function rectangle(center,axis,length,width) {
  const l=length/2,w=width/2;
  return [[-l,-w],[l,-w],[l,w],[-l,w]].map(([s,t])=>localPoint(center,axis,s,t));
}

function project([x,n],[u,v],[px,pn]) {
  return [(px-x)*u+(pn-n)*v,(pn-n)*u-(px-x)*v];
}

function prism(batch,foot,bottom,top,side,cap) {
  const lower=foot.map(p=>vertex(p,bottom)), upper=foot.map(p=>vertex(p,top));
  for(let i=0;i<4;i++) {
    const j=(i+1)%4;
    batch.quad(lower[i],lower[j],upper[j],upper[i],side);
  }
  batch.quad(...upper,cap);
}

function roofBoundary(rings) {
  const edges=[];
  let area=0,longest=null;
  for(let r=0;r<rings.length;r++) {
    const ring=rings[r], start=edges.length;
    let signedArea=0;
    for(let i=1;i<ring.length;i++) {
      const p=ring[i-1],q=ring[i], dx=q[0]-p[0],dn=q[1]-p[1];
      signedArea+=p[0]*q[1]-q[0]*p[1];
      const length=Math.hypot(dx,dn);
      if(length<1e-6) continue;
      const edge={p,q,length,axis:[dx/length,dn/length],bounds:extent([p,q])};
      edges.push(edge);
      if(r===0&&(!longest||length>longest.length)) longest=edge;
    }
    const inward=(signedArea<0?-1:1)*(r===0?1:-1);
    area+=Math.abs(signedArea)*.5*(r===0?1:-1);
    for(let i=start;i<edges.length;i++) edges[i].inward=inward;
  }
  return {edges,area,longest};
}

function fitsRectangle(center,axis,length,width,foot,rings,edges) {
  if(!containsPoint(center,rings)) return false;
  const [w,s,e,n]=extent(foot), local=[-length/2,-width/2,length/2,width/2];
  // A boundary crossing can cut through a rectangle whose corners all fit.
  // This check also rejects a courtyard hole entirely inside the rectangle.
  for(const {p,q,bounds:[pw,ps,pe,pn]} of edges) {
    if(pe<w||pw>e||pn<s||ps>n) continue;
    if(clipSegment(project(center,axis,p),project(center,axis,q),local)) return false;
  }
  return true;
}

function equipmentPanel(batch,center,axis,width,across,bottom,top,color) {
  const p=localPoint(center,axis,-width/2,across), q=localPoint(center,axis,width/2,across);
  batch.quad(vertex(p,bottom),vertex(q,bottom),vertex(q,top),vertex(p,top),color);
}

function fan(batch,polygonTop,center,axis,radius,y) {
  const outer=octagon.map(([s,t])=>localPoint(center,axis,s*radius,t*radius));
  const inner=octagon.map(([s,t])=>localPoint(center,axis,s*radius*.76,t*radius*.76));
  const top=y+.067;
  polygonTop(batch,[ringOf(inner)],()=>y+.02,vent);
  for(let i=0;i<8;i++) {
    const j=(i+1)%8, p=outer[i],q=outer[j], a=inner[i],b=inner[j];
    batch.quad(vertex(p,y),vertex(q,y),vertex(q,top),vertex(p,top),steel);
    batch.quad(vertex(a,y+.02),vertex(a,top),vertex(b,top),vertex(b,y+.02),steel);
    batch.quad(vertex(p,top),vertex(q,top),vertex(b,top),vertex(a,top),lid);
  }
  for(const t of [-.36,0,.36]) {
    const slat=localPoint(center,axis,0,t*radius);
    batch.quad(...rectangle(slat,axis,radius*(t===0?1.58:1.27),.025).map(p=>vertex(p,top+.001)),steel);
  }
}

function mechanicalUnit(batch,polygonTop,center,axis,length,width,roof,large) {
  const shoulders=roof+(large?.80:.61);
  prism(batch,rectangle(center,axis,length-.15,width-.15),roof,roof+.14,concrete,concrete);
  prism(batch,rectangle(center,axis,length-.12,width-.12),roof+.14,shoulders,steel,steel);
  prism(batch,rectangle(center,axis,length,width),shoulders,shoulders+.065,lid,lid);
  const side=-width/2+.06;
  equipmentPanel(batch,center,axis,length*.76,side-.006,roof+.27,shoulders-.07,vent);
  for(let i=0;i<3;i++) {
    const bottom=roof+.29+i*(shoulders-roof-.35)/3;
    equipmentPanel(batch,center,axis,length*.73,side-.012,bottom,bottom+.023,lid);
  }
  for(const along of large?[-length*.23,length*.23]:[0]) {
    const radius=Math.min(.38,width*.32,length*.21);
    fan(batch,polygonTop,localPoint(center,axis,along,0),axis,radius,shoulders+.065);
  }
}

function roofAccess(batch,center,axis,length,width,roof,color) {
  prism(batch,rectangle(center,axis,length-.20,width-.20),roof,roof+2.04,color,color);
  prism(batch,rectangle(center,axis,length,width),roof+2.04,roof+2.16,concrete,coping);
  const side=-width/2+.10;
  equipmentPanel(batch,center,axis,.93,side-.008,roof,roof+1.91,lid);
  equipmentPanel(batch,center,axis,.79,side-.016,roof+.025,roof+1.83,vent);
}

function skylight(batch,center,axis,length,width,roof) {
  const curb=roof+.18, ridge=curb+.48;
  prism(batch,rectangle(center,axis,length,width),roof,curb,steel,steel);
  const point=(along,across)=>vertex(localPoint(center,axis,along,across),ridge-.48*Math.abs(across)/(width/2));
  for(const end of [-length/2,length/2]) {
    batch.triangle(point(end,-width/2),point(end,0),point(end,width/2),steel);
  }
  for(const side of [-1,1]) {
    const edge=side*width/2;
    for(let bay=0;bay<3;bay++) {
      const start=length*(bay/3-.5),end=start+length/3;
      for(const [a,b,finish] of [[start,start+.05,steel],[start+.05,end-.05,skylightGlass],[end-.05,end,steel]]) {
        batch.quad(point(a,edge),point(b,edge),point(b,0),point(a,0),finish);
      }
    }
  }
}

function solarRack(batch,center,axis,length,width,roof) {
  const height=t=>roof+.27+.27*(t/width+.5);
  const point=(s,t,offset=0)=>vertex(localPoint(center,axis,s,t),height(t)+offset);
  const strip=(a,b,c,d,color,offset=0)=>batch.quad(point(a,c,offset),point(b,c,offset),point(b,d,offset),point(a,d,offset),color);
  const half=width/2;
  for(const s of [-length*.32,length*.32]) for(const t of [-width*.34,width*.34]) {
    const foot=localPoint(center,axis,s,t);
    prism(batch,rectangle(foot,axis,.37,.23),roof,roof+.095,concrete,concrete);
    prism(batch,rectangle(foot,axis,.10,.09),roof+.095,height(t),steel,steel);
  }
  for(const t of [-width*.34,width*.34]) {
    const foot=localPoint(center,axis,0,t);
    prism(batch,rectangle(foot,axis,length-.12,.07),height(t)-.06,height(t),steel,steel);
  }
  for(let i=0;i<3;i++) {
    const a=-length/2+length*i/3+.014,b=a+length/3-.028;
    strip(a,b,-half,half,lid);
    strip(a+.03,b-.03,-half+.03,half-.03,solarCell,.008);
    for(let row=1;row<6;row++) {
      const t=-half+width*row/6;
      strip(a+.03,b-.03,t-.007,t+.007,cellLine,.010);
    }
    strip((a+b)/2-.009,(a+b)/2+.009,-half+.03,half-.03,cellLine,.012);
  }
}

export function addMaxRoofDetails(batch,building,polygonTop,allowRoofDetail=()=>true) {
  const {rings,roof,base,tint}=building;
  if(roof-base<3) return;
  const {edges,area,longest}=roofBoundary(rings);
  if(!longest||area<4) return;
  const color=masonry[tint]??masonry[0];
  const parapetTop=roof+Math.min(.87,.53+(roof-base)*.009);
  const fits=(center,axis,length,width,foot)=>fitsRectangle(center,axis,length,width,foot,rings,edges);
  for(const {p,q,length,axis,inward} of edges.filter(edge=>edge.length>=1.55).sort((a,b)=>b.length-a.length).slice(0,14)) {
    const mid=[(p[0]+q[0])/2,(p[1]+q[1])/2];
    const center=localPoint(mid,axis,0,inward*.235), span=length-.90;
    const cap=rectangle(center,axis,span,.34);
    if(!fits(center,axis,span,.34,cap)||!allowRoofDetail(cap,roof,parapetTop)) continue;
    prism(batch,rectangle(center,axis,span-.045,.245),roof,parapetTop-.075,color,color);
    prism(batch,cap,parapetTop-.075,parapetTop,concrete,coping);
  }

  if(area<11||roof-base<4.5) return;
  const {p:origin,axis}=longest;
  const [w,s,e,n]=extent(rings[0].map(p=>project(origin,axis,p)));
  const count=area>=320?3:area>=95?2:1, placements=[];
  for(const across of positions) for(const along of positions) {
    const x=w+(e-w)*along, y=s+(n-s)*across;
    const solar=placements.length===count+1&&area>=180;
    const lightwell=placements.length===count&&area>=95;
    const access=placements.length===0&&roof-base>=13&&area>=150;
    const large=!access&&area>=92;
    const [length,width,rise]=solar?[3.48,1.82,.56]:lightwell?[3.1,1.6,.66]:access?[2.6,2.1,2.16]:large?[2.9,1.48,.94]:[1.46,1.05,.75];
    const center=localPoint(origin,axis,x,y);
    if(placements.some(other=>Math.abs(other.x-x)<(other.length+length)/2+.8&&
      Math.abs(other.y-y)<(other.width+width)/2+.8)) continue;
    const reserveLength=length+1.08,reserveWidth=width+1.08;
    if(!fits(center,axis,reserveLength,reserveWidth,rectangle(center,axis,reserveLength,reserveWidth))) continue;
    if(!allowRoofDetail(rectangle(center,axis,length,width),roof,roof+rise)) continue;
    if(solar) solarRack(batch,center,axis,length,width,roof);
    else if(lightwell) skylight(batch,center,axis,length,width,roof);
    else if(access) roofAccess(batch,center,axis,length,width,roof,color);
    else mechanicalUnit(batch,polygonTop,center,axis,length,width,roof,large);
    placements.push({x,y,length,width});
    if(solar||(lightwell&&area<180)||(placements.length>=count&&area<95)) return;
  }
}
