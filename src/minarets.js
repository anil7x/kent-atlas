import {Color} from 'three';
import {containsPoint,frame} from './geo.js';
import {extent} from './footprints.js';

// OSM contributors, ODbL. Minaret way centres for Sultanahmet and Süleymaniye.
// OpenMapTiles can dissolve several towers under one ID and omit tower:type.
const towers=[
  [28.97690504,41.00559590,64,3],[28.97737154,41.00527100,64,3],
  [28.97687414,41.00486330,64,3],[28.97640597,41.00520569,64,3],
  [28.97591374,41.00555490,54,2],[28.97643214,41.00596230,54,2],
  [28.96347699,41.01606422,55,3],[28.96310739,41.01637212,55,2],
  [28.96372139,41.01678832,55,2],[28.96408879,41.01648172,55,3],
];

export function mappedLandmarks(buildings,bounds) {
  const [w,s,e,n]=bounds;
  const nearby=towers.filter(([x,y])=>w<x&&x<e&&s<y&&y<n);
  if(!nearby.length&&!buildings.some(b=>b.sourceId?.startsWith('4005620882:'))) return buildings;
  const {xy}=frame(bounds),matches=new Map();
  for(const [lon,lat,height,galleries] of nearby) {
    const p=xy([lon,lat]);
    let nearest=null,distance=Infinity;
    for(const building of buildings) {
      if(building.minHeight>0||Math.abs(building.height-height)>3||matches.has(building)) continue;
      const [a,b,c,d]=extent(building.rings[0]);
      if(c-a>11||d-b>11) continue;
      const separation=Math.hypot((a+c)/2-p[0],(b+d)/2-p[1]);
      if(separation<distance&&(containsPoint(p,building.rings)||separation<1.6)) {
        nearest=building;distance=separation;
      }
    }
    if(nearest) matches.set(nearest,galleries);
  }
  return buildings.map(b=>{
    if(matches.has(b)) return {...b,kind:'minaret',galleries:matches.get(b)};
    // The same Istanbul data includes the main dome as a separate roof volume.
    if(b.sourceId?.split(':')[0]==='4005620882'&&b.minHeight>0) return {...b,roofShape:'dome'};
    return b;
  });
}

const limestone=new Color('#d6c6ab'),lightStone=new Color('#eadcc6'),shadowStone=new Color('#b9a68c');
const lead=new Color('#596974'),edgeMetal=new Color('#879098'),brass=new Color('#c79d4e');

export function addMinaret(batch,{rings,roof,base,galleries=1},detail) {
  const ring=rings[0],[west,south,east,north]=extent(ring);
  const x=(west+east)/2,n=(south+north)/2,height=roof-base;
  if(height<=1||!containsPoint([x,n],rings)) return false;
  let radius=Infinity;
  for(const loop of rings) for(let i=1;i<loop.length;i++) {
    const [a,b]=loop[i-1],[c,d]=loop[i],dx=c-a,dn=d-b;
    const t=Math.max(0,Math.min(1,((x-a)*dx+(n-b)*dn)/(dx*dx+dn*dn||1)));
    radius=Math.min(radius,Math.hypot(x-a-t*dx,n-b-t*dn));
  }
  if(radius<.16||!Number.isFinite(radius)) return false;
  const sides=detail?32:16;
  const profile=(y,r,i,flutes=false)=>{
    const angle=i*2*Math.PI/sides;
    const size=r*radius*(flutes&&i%2?.95:1);
    return [x+size*Math.cos(angle),base+y*height,-n+size*Math.sin(angle)];
  };
  function band(y0,r0,y1,r1,color,fluted=false,topFluted=fluted) {
    for(let i=0;i<sides;i++) {
      const a=profile(y0,r0,i,fluted),b=profile(y0,r0,i+1,fluted);
      const c=profile(y1,r1,i+1,topFluted),d=profile(y1,r1,i,topFluted);
      if(r1===0) batch.triangle(b,a,d,color);
      else batch.quad(b,a,d,c,color);
    }
  }
  band(0,.91,.11,.91,limestone);
  band(.11,.91,.115,.96,lightStone);
  band(.115,.96,.124,.96,lightStone);
  band(.124,.96,.17,.62,shadowStone);
  band(.17,.62,.18,.61,lightStone,false,true);
  const ledges=galleries===3?[.42,.59,.74]:galleries===2?[.52,.74]:[.68];
  let last=.18,r=.61;
  for(const h of ledges) {
    band(last,r,h-.029,r,limestone,true);
    band(h-.029,r,h-.022,r+.10,shadowStone,true,false);
    band(h-.022,r+.10,h-.014,.87,lightStone);
    band(h-.014,.87,h-.007,.94,shadowStone);
    band(h-.007,.94,h,.98,lightStone);
    const upper=r*.90;
    band(h,.98,h,upper,lightStone,false,h!==ledges.at(-1));
    const rail=h+Math.min(.045,1.05/height);
    band(rail-.002,.95,rail,.95,lightStone);
    band(rail,.95,rail,.89,lightStone);
    band(rail,.89,rail-.002,.89,shadowStone);
    const posts=detail?16:8;
    for(let i=0;i<posts;i++) {
      const start=i*sides/posts,width=.20*sides/posts;
      const a=profile(h,.94,start),b=profile(h,.94,start+width);
      batch.quad(a,b,profile(rail,.94,start+width),profile(rail,.94,start),shadowStone);
    }
    if(detail) {
      const sill=base+h*height,doorHeight=Math.min(2.1,.06*height);
      const halfWidth=Math.min(.43,radius*upper*.36);
      const front=-n+radius*upper+.008;
      const sillCorner=[x,sill,front];
      const outline=[[x-halfWidth,sill,front],[x+halfWidth,sill,front]];
      for(let i=0;i<=8;i++) {
        const a=i*Math.PI/8;
        outline.push([x+halfWidth*Math.cos(a),sill+doorHeight-halfWidth+halfWidth*Math.sin(a),front]);
      }
      for(let i=1;i<outline.length;i++) batch.triangle(sillCorner,outline[i],outline[(i+1)%outline.length],lead);
    }
    last=h;r=upper;
  }
  band(last,r,.813,r,limestone);
  band(.813,r,.82,r+.09,lightStone);
  band(.82,r+.09,.826,r+.09,edgeMetal);
  band(.826,r+.09,.962,.05,lead);
  band(.962,.05,.975,.05,brass);
  band(.975,.05,.981,.105,brass);
  band(.981,.105,.987,.045,brass);
  band(.987,.045,1,0,brass);
  return true;
}
