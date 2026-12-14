import {Color} from 'three';
import {containsPoint} from './geo.js';
import {vertex} from './terrain.js';

const lead=new Color('#94a1a7'),stone=new Color('#d8cbb6'),rib=new Color('#b4bdc1');

export function addDome(batch,building) {
  const {rings,base,roof,elevated}=building;
  const points=rings[0].slice(0,-1);
  if(rings.length!==1||points.length<6||roof-base<1) return false;
  const center=points.reduce(([x,n],[a,b])=>[x+a/points.length,n+b/points.length],[0,0]);
  if(!containsPoint(center,rings)) return false;
  // A radial roof needs a convex support polygon, including after map clipping.
  const turns=points.map((p,i)=>{
    const a=points[(i+points.length-1)%points.length],b=points[(i+1)%points.length];
    return (p[0]-a[0])*(b[1]-p[1])-(p[1]-a[1])*(b[0]-p[0]);
  });
  if(turns.some(t=>t<-.01)&&turns.some(t=>t>.01)) return false;
  const spring=base+(roof-base)*(elevated?.12:.62);
  const crown=vertex(center,roof);
  const station=(point,step,offset=0)=>{
    const t=step*Math.PI/24,r=Math.cos(t);
    return vertex([center[0]+(point[0]-center[0])*r,center[1]+(point[1]-center[1])*r],
      spring+(roof-spring)*Math.sin(t)+offset);
  };
  for(let i=0;i<points.length;i++) {
    const p=points[i],q=points[(i+1)%points.length];
    batch.quad(vertex(p,base),vertex(q,base),vertex(q,spring),vertex(p,spring),stone);
    // The raised standing seam is part of each panel to avoid coplanar strips.
    const t=Math.min(.12,.07/Math.max(.1,Math.hypot(q[0]-p[0],q[1]-p[1])));
    const seam=[p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t];
    for(let j=0;j<11;j++) {
      batch.quad(station(p,j),station(seam,j,.035),station(seam,j+1,.035),station(p,j+1),rib);
      batch.quad(station(seam,j,.035),station(q,j),station(q,j+1),station(seam,j+1,.035),lead);
    }
    batch.triangle(station(p,11),station(seam,11,.035),crown,rib);
    batch.triangle(station(seam,11,.035),station(q,11),crown,lead);
  }
  return true;
}
