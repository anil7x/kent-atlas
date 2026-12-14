import * as T from 'three';
import {vertex} from './terrain.js';

export class Batch {
  position=[];
  color=[];
  uv=[];
  triangle(a,b,c,color,uv) {
    this.position.push(...a,...b,...c);
    this.color.push(color.r,color.g,color.b,color.r,color.g,color.b,color.r,color.g,color.b);
    if (uv) this.uv.push(...uv[0],...uv[1],...uv[2]);
  }
  quad(a,b,c,d,color,uv) {
    this.triangle(a,b,c,color,uv&&[uv[0],uv[1],uv[2]]);
    this.triangle(a,c,d,color,uv&&[uv[0],uv[2],uv[3]]);
  }
  geometry() {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(this.position,3));
    geometry.setAttribute('color',new T.Float32BufferAttribute(this.color,3));
    if(this.uv.length) geometry.setAttribute('uv',new T.Float32BufferAttribute(this.uv,2));
    geometry.computeVertexNormals();
    return geometry;
  }
  add(group, name, roughness=.9, map=null) {
    if (!this.position.length) return;
    const material = new T.MeshStandardMaterial({vertexColors:true,roughness,side:T.DoubleSide,map});
    const mesh = new T.Mesh(this.geometry(),material);
    mesh.name=name;
    group.add(mesh);
  }
}

// Finish large surfaces in bounded buffers so a city can retain every footprint.
export class ChunkedBatch extends Batch {
  chunks=[];
  triangle(a,b,c,color,uv) {
    if(this.position.length>=360000) {
      this.chunks.push(this.geometry());
      this.position=[];this.color=[];this.uv=[];
    }
    super.triangle(a,b,c,color,uv);
  }
  add(group,name,roughness=.9,map=null) {
    if(!this.position.length) return;
    const material=new T.MeshStandardMaterial({vertexColors:true,roughness,side:T.DoubleSide,map});
    this.chunks.push(this.geometry());
    for(const geometry of this.chunks) {
      const mesh=new T.Mesh(geometry,material);
      mesh.name=name;
      group.add(mesh);
    }
    this.chunks=[];this.position=[];this.color=[];this.uv=[];
  }
}

export function polygonTop(batch,rings,height,color,drape) {
  const paths = rings.map(ring=>ring.slice(0,-1).map(([x,n])=>new T.Vector2(x,n))).filter(ring=>ring.length>=3);
  if (!paths.length) return;
  const faces=T.ShapeUtils.triangulateShape(paths[0],paths.slice(1));
  const points=paths.flat().map(({x,y})=>[x,y]);
  const emit=(a,b,c)=>batch.triangle(vertex(a,height(a)),vertex(b,height(b)),vertex(c,height(c)),color);
  for (const [a,b,c] of faces) {
    const p=points[a], q=points[b], r=points[c];
    const polygon=(q[0]-p[0])*(r[1]-p[1]) < (q[1]-p[1])*(r[0]-p[0]) ? [p,r,q] : [p,q,r];
    if(drape) drape(polygon,emit); else emit(...polygon);
  }
}
