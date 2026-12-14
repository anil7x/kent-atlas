import {Box3,Color,Group,Vector3} from 'three';
import {Batch,polygonTop} from './meshBatch.js';
import {vertex} from './terrain.js';
import {addMaxFacadeDetails} from './buildingFacadeDetails.js';
import {addMaxRoofDetails} from './buildingRoofDetails.js';
import {masonryTexture} from './buildingMasonry.js';

const ground={sample:()=>0,edgeProfile:()=>[{height:0}]};
const clear=()=>true;

export function architecturalProp({shape,size,color,storeys}) {
  const [width,height,depth]=size;
  const floors=storeys??Math.max(1,Math.min(52,Math.round(height/3.15)));
  // Work at architectural scale even when the prompt describes a scale model.
  const wallHeight=floors*3.15;
  const ratio=wallHeight/height;
  const x=Math.max(1.7,Math.min(150,width*ratio/2)),n=Math.max(1.7,Math.min(150,depth*ratio/2));
  const ring=[[-x,-n],[x,-n],[x,n],[-x,n],[-x,-n]];
  const building={rings:[ring],base:0,roof:wallHeight,height:wallHeight,tint:0,storeys:floors,
    kind:shape==='apartment'?'apartments':shape};
  const model=new Group(),body=new Batch(),facade=new Batch(),roof=new Batch(),masonry=new Batch();
  const wall=new Color(color),roofColor=new Color(shape==='house'?'#905948':'#bfc6c6');
  for(let i=0;i<4;i++) {
    const a=ring[i],b=ring[i+1];
    body.quad(vertex(a,0),vertex(b,0),vertex(b,wallHeight),vertex(a,wallHeight),wall);
  }
  polygonTop(body,[ring],()=>0,wall);
  if(shape==='house') {
    // Keep the ridge along the longer side of the house.
    const alongX=x>=n, rise=Math.min(x,n)*.54;
    const peak=p=>vertex(alongX?[p[0],0]:[0,p[1]],wallHeight+rise);
    for(let i=0;i<4;i++) {
      const a=ring[i],b=ring[i+1];
      if((alongX&&a[0]===b[0])||(!alongX&&a[1]===b[1])) roof.triangle(vertex(a,wallHeight),vertex(b,wallHeight),peak(a),wall);
      else roof.quad(vertex(a,wallHeight),vertex(b,wallHeight),peak(b),peak(a),roofColor);
    }
    const along=alongX?x:n,across=alongX?n:x;
    const point=(u,v,y)=>vertex(alongX?[u,v]:[v,u],y);
    const slope=v=>wallHeight+rise*(1-Math.abs(v)/across);
    const seam=roofColor.clone().multiplyScalar(.78);
    const panels=Math.min(96,Math.ceil(2*along/.55));
    for(let i=1;i<panels;i++) {
      const u=along*(2*i/panels-1);
      for(const eave of [across,-across]) {
        for(const edge of [-.024,.024]) {
          roof.quad(point(u+edge,eave,wallHeight),point(u,eave,wallHeight+.032),
            point(u,0,slope(0)+.032),point(u+edge,0,slope(0)),seam);
        }
      }
    }
    // The chimney flashing follows the roof pitch on all four sides.
    const chimney=(w,d)=>[[-w,-d],[w,-d],[w,d],[-w,d]].map(([a,b])=>[along*.48+a,across*.33+b]);
    const top=slope(across*.33-.3)+.91;
    const stack=chimney(.30,.25);
    const flashing=chimney(.42,.37),cap=chimney(.36,.31);
    for(let i=0;i<4;i++) {
      const j=(i+1)%4,a=stack[i],b=stack[j],f=flashing[i],g=flashing[j];
      roof.quad(point(...f,slope(f[1])+.042),point(...g,slope(g[1])+.042),point(...b,slope(b[1])+.14),point(...a,slope(a[1])+.14),seam);
      roof.quad(point(...a,slope(a[1])+.14),point(...b,slope(b[1])+.14),point(...b,top),point(...a,top),wall);
      roof.quad(point(...cap[i],top),point(...cap[j],top),point(...cap[j],top+.085),point(...cap[i],top+.085),seam);
    }
    roof.quad(...cap.map(p=>point(...p,top+.085)),seam);
  } else {
    polygonTop(body,[ring],()=>wallHeight,roofColor);
    addMaxRoofDetails(roof,building,polygonTop,clear);
  }
  addMaxFacadeDetails(facade,building,ground,1600,clear,masonry);
  body.add(model,'Building shell');
  facade.add(model,'Windows, entrance and facade',.62);
  roof.add(model,'Roof assembly',.75);
  if(masonry.position.length) masonry.add(model,'Masonry courses',.91,masonryTexture());
  const bounds=new Box3().setFromObject(model,true),center=bounds.getCenter(new Vector3());
  const span=bounds.getSize(new Vector3());
  for(const part of model.children) part.position.sub(center);
  model.scale.set(width/span.x,height/span.y,depth/span.z);
  return model;
}
