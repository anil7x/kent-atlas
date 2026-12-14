import {ShapeUtils,Vector2} from 'three';
import polygonClipping from 'polygon-clipping';
import ClipperLib from 'clipper-lib';
import {containsPoint} from './geo.js';

export const ringOf=points=>[...points,points[0]];
export function extent(points) {
  let west=Infinity,south=Infinity,east=-Infinity,north=-Infinity;
  for(const [x,y] of points) {
    west=Math.min(west,x); south=Math.min(south,y); east=Math.max(east,x); north=Math.max(north,y);
  }
  return [west,south,east,north];
}

export function footprintIndex(step=96) {
  const bins=new Map();
  function visit([w,s,e,n],callback) {
    for(let i=Math.floor(w/step);i<=Math.floor(e/step);i++) for(let j=Math.floor(s/step);j<=Math.floor(n/step);j++) callback(`${i}:${j}`);
  }
  return {
    add(rings,value) {
      const box=extent(rings[0]), item={rings,value,box};
      visit(box,key=>{
        if(!bins.has(key)) bins.set(key,[]);
        bins.get(key).push(item);
      });
    },
    near(points) {
      const box=extent(points), result=new Set();
      visit(box,key=>{
        for(const item of bins.get(key)??[]) {
          const [a,b,c,d]=item.box;
          if(a<box[2]&&b<box[3]&&c>box[0]&&d>box[1]) result.add(item);
        }
      });
      return [...result];
    },
  };
}

export function footprintMask(step) {
  const regions=footprintIndex(step), boundaries=footprintIndex(step);
  return {
    add(rings,value) {
      const indexed=rings.some(r=>r.length>40);
      const item={rings,value,indexed};
      regions.add(rings,item);
      if(indexed) for(const ring of rings) for(let i=1;i<ring.length;i++) boundaries.add([[ring[i-1],ring[i]]],item);
    },
    classify(points,accept=()=>true) {
      const candidates=regions.near(points).filter(({value:item})=>accept(item.value));
      if(!candidates.length) return {coverage:[],crossings:[]};
      const edges=candidates.some(({value})=>value.indexed)?new Set(boundaries.near(points).map(({value})=>value)):null;
      const [w,s,e,n]=extent(points), center=[(w+e)/2,(s+n)/2];
      const coverage=[],crossings=[];
      for(const {value:item} of candidates) {
        const crosses=item.indexed?edges.has(item):item.rings.some(ring=>ring.some((q,i)=>{
          if(!i) return false;
          const p=ring[i-1];
          return Math.min(p[0],q[0])<e&&Math.max(p[0],q[0])>w&&Math.min(p[1],q[1])<n&&Math.max(p[1],q[1])>s;
        }));
        if(crosses) crossings.push(item);
        else if(containsPoint(center,item.rings)) coverage.push(item);
      }
      return {coverage,crossings};
    },
  };
}

export function difference(rings, blockers, onError) {
  if(!blockers.length) return [rings];
  // Independently clipped edges can be nearly identical even with two polygons.
  // Align to the same millimetre grid and cut one mask at a time.
  const [x,y]=rings[0][0];
  for(const scale of [1000,100]) {
    try {
      const x0=Math.round(x*scale),y0=Math.round(y*scale);
      const grid=polygon=>polygon.map(ring=>ring.map(([px,py])=>[Math.round(px*scale)-x0,Math.round(py*scale)-y0]));
      let pieces=[grid(rings)];
      for(const blocker of blockers) {
        if(!pieces.length) break;
        pieces=polygonClipping.difference(pieces,grid(blocker));
      }
      return pieces.map(polygon=>polygon.map(ring=>ring.map(([px,py])=>[(x0+px)/scale,(y0+py)/scale])));
    } catch { /* Try the next clipping pass. */ }
  }
  // Touching edges can defeat both floating sweeps. Resolve their winding in
  // integer millimetres, keeping a mask's holes and overlapping solid masks.
  const {Clipper,PolyType,ClipType,PolyTree,PolyFillType,JS}=ClipperLib;
  const clip=new Clipper();
  const paths=polygon=>polygon.map((ring,index)=>{
    const path=ring.map(([px,py])=>({X:Math.round((px-x)*1000),Y:Math.round((py-y)*1000)}));
    if(Clipper.Orientation(path)!==(index===0)) path.reverse();
    return path;
  });
  if(!clip.AddPaths(paths(rings),PolyType.ptSubject,true)) return [];
  for(const blocker of blockers) clip.AddPaths(paths(blocker),PolyType.ptClip,true);
  const tree=new PolyTree(),fill=PolyFillType.pftNonZero;
  if(!clip.Execute(ClipType.ctDifference,tree,fill,fill)) {
    onError?.();
    return [];
  }
  return JS.PolyTreeToExPolygons(tree).map(({outer,holes})=>[outer,...holes].map(path=>
    ringOf(path.map(({X,Y})=>[x+X/1000,y+Y/1000]))));
}

export function triangles(rings,emit) {
  if(rings.length===1&&rings[0].length===4) {
    const [a,b,c]=rings[0], winding=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
    if(Math.abs(winding)>1e-8) emit(a,winding>0?b:c,winding>0?c:b);
    return;
  }
  const loops=rings.map(ring=>ring.slice(0,-1).map(([x,y])=>new Vector2(x,y))).filter(ring=>ring.length>=3);
  if(!loops.length) return;
  const points=loops.flat().map(({x,y})=>[x,y]);
  for(const face of ShapeUtils.triangulateShape(loops[0],loops.slice(1))) {
    const [a,b,c]=face.map(i=>points[i]);
    const winding=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
    if(Math.abs(winding)>1e-8) emit(a,winding>0?b:c,winding>0?c:b);
  }
}
