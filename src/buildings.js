import * as T from 'three';
import {vertex,clamp} from './terrain.js';
import {containsPoint} from './geo.js';
import {addMaxFacadeDetails} from './buildingFacadeDetails.js';
import {addMaxRoofDetails} from './buildingRoofDetails.js';
import {masonryTexture} from './buildingMasonry.js';
import {addMinaret} from './minarets.js';
import {addDome} from './domes.js';
import {ChunkedBatch} from './meshBatch.js';

const walls=['#bbc4cb','#c5cbd1','#d0d4d7','#b2bbc3','#c5c9c9'].map(h=>new T.Color(h));
const roofs=['#e1e5e8','#dcdee0','#ebedef','#d3d9df','#e2e6e8'].map(h=>new T.Color(h));
const foundation=new T.Color('#a7a9a9');
const trim=new T.Color('#dbe0e4'), glass=new T.Color('#4e6573'), shadow=new T.Color('#566672');
const tiledRoof=['#a6634c','#a9785d','#555e63','#865540','#626c6a'].map(h=>new T.Color(h));
const at=(p,q,t)=>[p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t];

function addGabledRoof(batch,building) {
  const {rings:[ring],roof:y,roofPitch,tint}=building;
  const length=(p,q)=>Math.hypot(q[0]-p[0],q[1]-p[1]);
  const [a,b,c,d]=length(ring[0],ring[1])<length(ring[1],ring[2])
    ?ring:[ring[1],ring[2],ring[3],ring[0]];
  const ridge=y+Math.min(5,Math.min(length(a,b),length(c,d))*roofPitch*.5);
  const p=vertex(at(a,b,.5),ridge),q=vertex(at(c,d,.5),ridge);
  const [va,vb,vc,vd]=[a,b,c,d].map(point=>vertex(point,y));
  batch.triangle(va,vb,p,walls[tint]);
  batch.triangle(vc,vd,q,walls[tint]);
  batch.quad(vb,vc,q,p,tiledRoof[tint]);
  batch.quad(vd,va,p,q,tiledRoof[tint]);
}

function facadeTile(style) {
  const size=64,rgba=new Uint8Array(size*size*4);
  const paint=(x,y,w,h,r,g,b)=>{
    for(let row=y;row<y+h;row++) for(let col=x;col<x+w;col++) rgba.set([r,g,b,255],4*(row*size+col));
  };
  paint(0,0,64,64,249,246,240);
  paint(0,2,64,2,213,213,209);
  paint(12,14,40,39,192,192,184);
  paint(15,17,34,33,83,106,116);
  paint(16,34,32,15,108,133,143);
  paint(31,17,2,33,190,196,193);
  paint(15,32,34,2,188,193,190);
  paint(10,12,44,3,217,219,212);
  if(style==='glass') {
    paint(0,0,64,64,103,134,146);
    paint(1,37,62,24,130,153,160);
    paint(0,0,64,12,138,149,151);
    paint(0,10,64,2,190,199,195);
    paint(0,61,64,3,182,191,191);
    for(const col of [0,32]) paint(col,0,2,64,192,199,194);
  } else if(style==='brick') {
    paint(0,0,64,64,198,165,145);
    for(let row=0;row<64;row+=4) {
      paint(0,row,64,1,204,181,161);
      for(let col=(row%8)*1.5;col<64;col+=12) paint(col,row,1,4,204,181,161);
    }
    paint(10,11,44,43,230,216,194);
    paint(13,14,38,37,88,109,117);
    paint(14,36,36,14,111,131,138);
    paint(30,14,3,37,211,199,183);
    paint(8,10,48,3,225,217,207);
  }
  const tile=new T.DataTexture(rgba,size,size);
  tile.wrapS=tile.wrapT=T.RepeatWrapping;
  tile.magFilter=T.LinearFilter;
  tile.minFilter=T.LinearMipmapLinearFilter;
  tile.generateMipmaps=true;
  tile.colorSpace=T.SRGBColorSpace;
  tile.needsUpdate=true;
  return tile;
}

export function measureBuildings(features,surface) {
  return features.map(feature=>{
    const {rings,height,minHeight}=feature;
    const heights=[];
    for (const ring of rings) for(let i=1;i<ring.length;i++) {
      for(const {height} of surface.edgeProfile(ring[i-1],ring[i])) heights.push(height);
    }
    heights.sort((a,b)=>a-b);
    const bottom=heights[0], ground=heights.at(-1), typical=heights[Math.floor(heights.length/2)];
    const [x,y]=rings[0][0];
    const seed=Math.abs(Math.sin(x*19.2+y*64.7)*43758.5453%1);
    const roof=Math.max(typical+height,ground+Math.min(1.6,height*.24))+seed*.035;
    const elevated=minHeight>.1;
    const base=elevated?Math.min((ground+bottom)/2+minHeight,roof-.5):bottom-.24;
    return {...feature,base,roof,elevated,tint:Math.floor(seed*walls.length)};
  });
}

function supportRaised(batch,{rings,base},surface,hasSupport,clearBelow) {
  const points=rings[0];
  const w=Math.min(...points.map(p=>p[0])), e=Math.max(...points.map(p=>p[0]));
  const s=Math.min(...points.map(p=>p[1])), n=Math.max(...points.map(p=>p[1]));
  const dx=Math.max(2.5,(e-w)/6),dy=Math.max(2.5,(n-s)/6);
  for(let x=w+Math.min(dx*.5,(e-w)/2);x<e;x+=dx) for(let y=s+Math.min(dy*.5,(n-s)/2);y<n;y+=dy) {
    const center=[x,y], height=base-surface.sample(center);
    if(height<.3||!containsPoint(center,rings)||hasSupport(center,base)) continue;
    const r=Math.min(.85,Math.max(.28,height*.065));
    const feet=[[x-r,y-r],[x+r,y-r],[x+r,y+r],[x-r,y+r]];
    if(!feet.every(point=>containsPoint(point,rings))||!clearBelow(feet)) continue;
    const bottom=Math.min(...feet.map(surface.sample))-.25;
    for(let i=0;i<4;i++) {
      const p=feet[i],q=feet[(i+1)%4];
      batch.quad(vertex(p,bottom),vertex(q,bottom),vertex(q,base),vertex(p,base),foundation);
    }
  }
}

function sideDetails(batch,ring,p,q,length,base,roof,surface,level,limit) {
  const ground=Math.max(base+.3,surface.sample(at(p,q,.5))+.16);
  const floors=clamp(Math.round((roof-ground)/3.2),0,38);
  if(roof-ground<3||length<2.7||!floors||!limit.left) return;
  const area=ring.slice(1).reduce((sum,b,i)=>sum+ring[i][0]*b[1]-b[0]*ring[i][1],0);
  const dir=area>=0?1:-1, nx=(q[1]-p[1])/length*dir, ny=(p[0]-q[0])/length*dir;
  const bays=Math.min(28,Math.max(1,Math.round(length/3.1))), story=(roof-ground)/floors;
  const point=(t,depth)=>{const [x,y]=at(p,q,t);return [x+nx*depth,y+ny*depth];};
  const panel=(start,end,bottom,top,depth,color)=>{
    const a=point(start,depth), b=point(end,depth);
    batch.quad(vertex(a,bottom),vertex(b,bottom),vertex(b,top),vertex(a,top),color);
  };
  const tall=roof-ground>24, slender=length<8;
  panel(0,1,roof-.27,roof-.035,.078,trim);
  const step=floors>16&&!level.extra?2:1;
  for(let floor=0;floor<floors&&limit.left;floor+=step) {
    const y=ground+floor*story;
    for(let bay=0;bay<bays&&limit.left;bay++) {
      const begin=(bay+.19)/bays,end=(bay+.81)/bays;
      panel(begin,end,y+.22*story,y+.82*story,.052,trim);
      panel((bay+.24)/bays,(bay+.76)/bays,y+.27*story,y+.77*story,.077,glass);
      if(level.extra) {
        panel((bay+.485)/bays,(bay+.515)/bays,y+.27*story,y+.77*story,.089,trim);
        panel(begin,end,y+.195*story,y+.238*story,.13,shadow);
        if(!tall&&!slender&&floor===0&&bay%3===0) panel((bay+.36)/bays,(bay+.64)/bays,y,y+.69*story,.10,glass);
      }
      limit.left--;
    }
  }
}

function roofPlant(batch,building,level) {
  const {rings,roof}=building, outer=rings[0];
  const [x,y]=outer.slice(0,-1).reduce(([x,y],p,_,list)=>[x+p[0]/list.length,y+p[1]/list.length],[0,0]);
  for(const offset of level.extra?[0,2.5,-2.5]:[0]) {
    const p=[[x+offset-1,y-.65],[x+offset+1,y-.65],[x+offset+1,y+.65],[x+offset-1,y+.65]];
    if(!p.every(point=>containsPoint(point,rings))) continue;
    const h=roof+(offset===0?.85:.47);
    for(let i=0;i<4;i++) {
      const a=p[i],b=p[(i+1)%4];
      batch.quad(vertex(a,roof),vertex(b,roof),vertex(b,h),vertex(a,h),shadow);
    }
    batch.quad(...p.map(a=>vertex(a,h)),trim);
  }
}

function steppedTower(building,solid,wallBatch,polygonTop) {
  const {base,roof,tint,towerSetbacks}=building, outline=building.rings[0].slice(0,-1);
  const center=outline.reduce((sum,p)=>[sum[0]+p[0]/outline.length,sum[1]+p[1]/outline.length],[0,0]);
  let ring=outline, bottom=base;
  for(const stop of [...towerSetbacks,1]) {
    const top=base+(roof-base)*stop;
    const next=ring.map(p=>at(p,center,.22));
    for(let i=0;i<ring.length;i++) {
      const j=(i+1)%ring.length,p=ring[i],q=ring[j];
      const bays=Math.max(1,Math.round(Math.hypot(q[0]-p[0],q[1]-p[1])/3.7));
      const floors=Math.max(1,Math.round((top-bottom)/3.5));
      wallBatch.quad(vertex(p,bottom),vertex(q,bottom),vertex(q,top),vertex(p,top),walls[tint],
        wallBatch===solid?undefined:[[0,0],[bays,0],[bays,floors],[0,floors]]);
      if(stop<1) solid.quad(vertex(p,top),vertex(q,top),vertex(next[j],top),vertex(next[i],top),roofs[tint]);
    }
    if(stop===1) polygonTop(solid,[[...ring,ring[0]]],()=>roof,roofs[tint]);
    ring=next;bottom=top;
  }
}

export function addBuildings(features,surface,layer,Batch,polygonTop,hasSupport,level,clearBelow=()=>true,maxClearance) {
  const solid=new ChunkedBatch(),supports=new ChunkedBatch(),details=new ChunkedBatch(),roofDetails=new Batch(),minarets=new Batch();
  const domes=new Batch();
  const tiledWalls={stone:new ChunkedBatch(),glass:new ChunkedBatch(),brick:new ChunkedBatch()};
  const masonry=new Batch();
  const limit={left:level?.extra?29000:8500};
  const eligible=maxClearance?features.filter(building=>!building.elevated&&building.height>=2.7).length:0;
  const stride=Math.max(1,Math.ceil(eligible/1400));
  const detailedCount=Math.ceil(eligible/stride);
  const roofStride=Math.max(1,Math.ceil(detailedCount/340));
  const windowBudget=Math.min(220,Math.max(18,Math.floor(30000/Math.max(1,detailedCount))));
  let candidate=0;
  for(const building of features) {
    const {rings,base,roof,elevated,tint}=building;
    if(building.towerSetbacks) {
      steppedTower(building,solid,maxClearance||level?.detailed?tiledWalls.glass:solid,polygonTop);
      continue;
    }
    if(building.kind==='minaret'&&addMinaret(minarets,building,Boolean(maxClearance||level?.bridgeDetail>=2))) continue;
    if(building.roofShape==='dome'&&addDome(domes,building)) continue;
    const index=maxClearance&&!elevated&&building.height>=2.7?candidate++:-1;
    const tiled=index>=0&&index%stride!==0;
    const simpleWalls=new Set();
    const allow=maxClearance&&((points,low,high)=>maxClearance(points,low,high,building));
    if(index>=0&&!tiled) addMaxFacadeDetails(details,building,surface,windowBudget,allow,masonry,simpleWalls);
    const style=building.kind==='office'||(roof-base>25&&tint%3!==0)?'glass':tint%3===1?'brick':'stone';
    if(elevated) supportRaised(supports,building,surface,hasSupport,clearBelow);
    for(const ring of rings) for(let i=1;i<ring.length;i++) {
      const p=ring[i-1],q=ring[i];
      const length=Math.hypot(q[0]-p[0],q[1]-p[1]);
      if(length<.005) continue;
      if((tiled||simpleWalls.has(q)||(maxClearance&&elevated&&roof-base>4))&&length>=2.3) {
        const bays=Math.max(1,Math.round(length/(style==='glass'?3.8:3.1))),floors=Math.max(1,Math.round((roof-base)/3.15));
        tiledWalls[style].quad(vertex(p,base),vertex(q,base),vertex(q,roof),vertex(p,roof),walls[tint],[[0,0],[bays,0],[bays,floors],[0,floors]]);
      } else solid.quad(vertex(p,base),vertex(q,base),vertex(q,roof),vertex(p,roof),walls[tint]);
      if(!maxClearance&&level?.detailed&&!elevated) sideDetails(details,ring,p,q,Math.hypot(q[0]-p[0],q[1]-p[1]),base,roof,surface,level,limit);
    }
    if(building.roofPitch>0&&rings[0].length===5&&rings.length===1) {
      addGabledRoof(solid,building);
      continue;
    }
    polygonTop(solid,rings,()=>roof,roofs[tint]);
    if(!maxClearance) {
      if(level?.detailed&&!elevated&&limit.left&&building.height>6) roofPlant(details,building,level);
      continue;
    }
    if(index<0||tiled) continue;
    if((index/stride)%roofStride===0&&roofDetails.position.length<1000000) addMaxRoofDetails(roofDetails,building,polygonTop,allow);
  }
  solid.add(layer,'Building footprints');
  for(const [style,batch] of Object.entries(tiledWalls)) {
    if(batch.position.length) batch.add(layer,'City window facades - '+style,style==='glass'?.48:.82,facadeTile(style));
  }
  minarets.add(layer,'Minarets',.81);
  domes.add(layer,'Lead dome roofs',.69);
  supports.add(layer,'Foundation piers');
  details.add(layer,'Building facade and roof detail');
  if(masonry.position.length) masonry.add(layer,'Masonry courses',.91,masonryTexture());
  roofDetails.add(layer,'Rooftop parapets and equipment');
}
