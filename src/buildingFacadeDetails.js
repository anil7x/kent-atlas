import {Color} from 'three';
import {clamp,vertex} from './terrain.js';
import {extent} from './footprints.js';

const finish=(trim,glass,light,metal)=>({trim:new Color(trim),glass:new Color(glass),light:new Color(light),metal:new Color(metal)});
const residential=[finish('#d5c5b1','#385464','#65838b','#8d8177'),finish('#dfe6e4','#385266','#6d8791','#7c9193')];
const commercial=finish('#c2d0d6','#38596c','#72939f','#667c86');
const industrial=finish('#d8d9d4','#465d68','#7f9298','#78868a');
const white=new Color('#ffffff'),pipeFinish=new Color('#707b80');
const foliage=[new Color('#55704f'),new Color('#728854'),new Color('#667e4c')];

function widthOf(ring) {
  return ring.slice(1).reduce((length,point,i)=>length+Math.hypot(point[0]-ring[i][0],point[1]-ring[i][1]),0);
}

function outwardSign(ring,inset) {
  const signed=ring.slice(1).reduce((area,point,i)=>area+ring[i][0]*point[1]-point[0]*ring[i][1],0);
  return (signed>=0?1:-1)*(inset?-1:1);
}

function wallTools(batch,p,q,length,sign) {
  const x=(q[0]-p[0])/length,n=(q[1]-p[1])/length;
  const point=(s,depth)=>[p[0]+x*s+n*depth*sign,p[1]+n*s-x*depth*sign];
  const footprint=(start,end,depth)=>[point(start,.006),point(end,.006),point(end,depth),point(start,depth)];
  const panel=(start,end,bottom,top,depth,color)=>{
    const a=point(start,depth),b=point(end,depth);
    batch.quad(vertex(a,bottom),vertex(b,bottom),vertex(b,top),vertex(a,top),color);
  };
  const box=(start,end,bottom,top,depth,color)=>{
    const [a,b,c,d]=footprint(start,end,depth);
    panel(start,end,bottom,top,depth,color);
    batch.quad(vertex(a,top),vertex(d,top),vertex(c,top),vertex(b,top),color);
    batch.quad(vertex(a,bottom),vertex(b,bottom),vertex(c,bottom),vertex(d,bottom),color);
    batch.quad(vertex(a,bottom),vertex(d,bottom),vertex(d,top),vertex(a,top),color);
    batch.quad(vertex(b,bottom),vertex(c,bottom),vertex(c,top),vertex(b,top),color);
  };
  const returnPanel=(s,near,far,bottom,top,color)=>{
    const a=point(s,near),b=point(s,far);
    batch.quad(vertex(a,bottom),vertex(b,bottom),vertex(b,top),vertex(a,top),color);
  };
  const cladding=(batch,start,end,bottom,top)=>{
    const a=point(start,.019),b=point(end,.019),u=(end-start)/1.28,v=(top-bottom)/1.28;
    batch.quad(vertex(a,bottom),vertex(b,bottom),vertex(b,top),vertex(a,top),white,[[0,0],[u,0],[u,v],[0,v]]);
  };
  return {point,footprint,panel,box,returnPanel,cladding};
}

function downpipe(batch,wall,s,bottom,top) {
  const tube=(radius,lo,hi,color)=>{
    for(let i=0;i<8;i++) {
      const p=angle=>wall.point(s+radius*Math.cos(angle),.098+radius*Math.sin(angle));
      const a=p(i*Math.PI/4),b=p((i+1)*Math.PI/4);
      batch.quad(vertex(a,lo),vertex(b,lo),vertex(b,hi),vertex(a,hi),color);
    }
  };
  tube(.055,bottom,top,pipeFinish);
  for(let y=bottom+.50;y+.1<top;y+=Math.max(3,(top-bottom)/7)) {
    wall.box(s-.045,s+.045,y,y+.055,.053,pipeFinish);
    tube(.064,y,y+.055,commercial.trim);
  }
}

function planter(batch,wall,s,y,metal) {
  const base=(w,d,z)=>[[-w,-d],[w,-d],[w,d],[-w,d]].map(([a,b])=>vertex(wall.point(s+a,.78+b),z));
  const low=base(.30,.13,y),high=base(.34,.16,y+.34);
  batch.quad(...high,foliage[0]);
  for(let i=0;i<4;i++) batch.quad(low[i],low[(i+1)%4],high[(i+1)%4],high[i],metal);
  for(let i=0;i<3;i++) {
    const c=s+(i-1)*.19;
    const crown=Array.from({length:6},(_,k)=>vertex(wall.point(c+.14*Math.cos(k*Math.PI/3),.78+.13*Math.sin(k*Math.PI/3)),y+.44));
    const tip=vertex(wall.point(c+.033,.76),y+.59+(i%2)*.065);
    const stem=vertex(wall.point(c,.78),y+.335);
    for(let k=0;k<6;k++) {
      const a=crown[k],b=crown[(k+1)%6];
      batch.triangle(stem,b,a,foliage[(i+1)%3]);
      batch.triangle(a,b,tip,foliage[(k+i)%3]);
    }
  }
}

function windows(batch,wall,length,ground,roof,profile,limit,withBalconies,entryHalf,allow,storeys,masonry) {
  const {trim,glass,light,metal}=profile;
  const height=roof-ground;
  const floors=storeys??clamp(Math.round(height/3.15),1,52),story=height/floors;
  const bays=clamp(Math.round(length/(profile===industrial?4.6:3.1)),1,40),spacing=length/bays;
  const density=Math.min(1,Math.sqrt(limit/(bays*floors)));
  const rows=Math.max(1,Math.floor(floors*density)),columns=Math.max(1,Math.floor(bays*density));
  if(masonry&&story>1.5) {
    wall.cladding(masonry,.08,length-.08,ground,ground+story-.11);
    if(floors>1&&bays>=3&&profile!==industrial) {
      const center=spacing*1.5;
      wall.cladding(masonry,center-spacing*.46,center+spacing*.46,ground+story-.11,roof-.22);
    }
  }

  for(let row=0;row<rows;row++) {
    const floor=Math.floor((row+.5)*floors/rows);
    const y=ground+floor*story;
    for(let column=0;column<columns;column++) {
      const bay=Math.floor((column+.5)*bays/columns),center=(bay+.5)*spacing;
      const half=Math.min(1.18,spacing*(profile===commercial?.38:.29));
      const a=center-half,b=center+half,rail=Math.min(.085,half*.12);
      if(floor===0&&entryHalf&&a<length/2+entryHalf&&b>length/2-entryHalf) continue;
      const balconyHalf=Math.min(spacing*.46,half+.38);
      const left=center-balconyHalf,right=center+balconyHalf;
      const balcony=withBalconies&&bay%3===1&&floor%2===1&&allow(wall.footprint(left,right,1.13),y-.17,y+1.05);
      const lower=balcony?y+.075:y+story*.25,higher=y+story*(profile===industrial?.67:.84);
      wall.panel(a,b,lower,higher,.042,trim);
      wall.panel(a+rail,b-rail,lower+.075,higher-.07,.062,(bay+floor)%4===0?light:glass);
      wall.panel(center-.024,center+.024,lower+.075,higher-.07,.071,metal);
      wall.panel(a+rail,b-rail,lower+story*.23,lower+story*.252,.071,metal);
      if(limit>=16) {
        wall.returnPanel(a,.042,.13,lower,higher,trim);
        wall.returnPanel(b,.042,.13,lower,higher,trim);
        wall.box(a,b,higher-.06,higher+.04,.13,trim);
        if(!balcony&&(bay+floor*2)%5===0) {
          for(let slat=0;slat<4;slat++) {
            const y=higher-.13-slat*.092;
            if(y>lower+.18) wall.panel(a+rail,b-rail,y-.065,y,.069,trim);
          }
        }
      }
      if(!balcony) wall.box(a-.04,b+.04,lower-.065,lower+.027,.16,trim);
      if(balcony) {
        wall.box(left,right,y-.17,y,1.13,trim);
        for(const side of [left+.016,right-.016]) {
          wall.returnPanel(side,.04,1.11,y+.99,y+1.05,metal);
          for(const depth of [.37,.73]) wall.returnPanel(side,depth,depth+.035,y,y+.99,metal);
        }
        const posts=Math.max(3,Math.ceil((right-left)/.24));
        for(let post=0;post<=posts;post++) {
          const pos=left+.016+(right-left-.032)*post/posts;
          wall.panel(pos-.016,pos+.016,y,y+.99,1.11,metal);
        }
        wall.panel(left,right,y+.99,y+1.05,1.11,metal);
        if(limit>=16&&balconyHalf>.95&&(bay+floor)%4===2) planter(batch,wall,left+.4,y,metal);
      }
    }
  }
}

export function addMaxFacadeDetails(batch,building,surface,windowBudget,allow,masonry,simpleWalls) {
  const {rings,base,roof,tint,height,kind}=building;
  const [w,s,e,n]=extent(rings[0]);
  const profile=kind==='industrial'||kind==='warehouse'||(height<10&&(e-w)*(n-s)>670)?industrial:
    kind==='office'||kind==='commercial'||(height>=25&&!['apartments','residential'].includes(kind))?commercial:residential[tint%2];
  const perimeter=rings.reduce((sum,ring)=>sum+widthOf(ring),0);
  for(const [ringIndex,ring] of rings.entries()) {
    const sign=outwardSign(ring,ringIndex>0);
    let entryAdded=false;
    for(let i=1;i<ring.length;i++) {
      const p=ring[i-1],q=ring[i],length=Math.hypot(q[0]-p[0],q[1]-p[1]);
      if(length<2.3) continue;
      const wall=wallTools(batch,p,q,length,sign);
      const ground=surface.edgeProfile(p,q).reduce((level,point)=>Math.max(level,point.height+.16),base+.24);
      if(roof-ground<2.45) continue;
      const limit=Math.max(1,Math.round(windowBudget*length/perimeter));
      // Large city scenes can afford only a few 3D windows per tower face.
      // A single metre-scaled texture covers the complete face at that distance.
      const bays=Math.max(1,Math.round(length/3.1)),floors=Math.max(1,Math.round((roof-ground)/3.15));
      if(simpleWalls&&floors*bays>limit*2) {simpleWalls.add(q);continue;}
      if(!allow(wall.footprint(.08,length-.08,.16),ground,roof)) {simpleWalls?.add(q);continue;}
      wall.box(.08,length-.08,roof-.22,roof-.08,.11,profile.trim);
      if(limit>=16&&length>5&&ringIndex===0&&i%2===1&&allow(wall.footprint(.13,.27,.17),ground,roof)) {
        downpipe(batch,wall,.20,ground+.08,roof-.16);
      }
      const doorGround=surface.sample([(p[0]+q[0])/2,(p[1]+q[1])/2]);
      let entryHalf=0;
      if(ringIndex===0&&length>=3.8&&!entryAdded&&ground-doorGround<.45) {
        const center=length*.5,half=profile===industrial?.9:.57,top=Math.min(roof-.25,doorGround+2.22);
        if(allow(wall.footprint(center-half-.09,center+half+.09,.10),doorGround,top+.09)) {
          wall.panel(center-half-.09,center+half+.09,doorGround+.015,top+.09,.066,profile.trim);
          wall.panel(center-half,center+half,doorGround+.025,top,.084,profile.glass);
          wall.panel(center-.032,center+.032,doorGround+.025,top,.097,profile.metal);
          wall.panel(center+half*.60,center+half*.69,doorGround+.91,doorGround+1.17,.105,profile.light);
          const canopyHalf=Math.min(half+.38,length*.45);
          if(top+.30<roof&&allow(wall.footprint(center-canopyHalf,center+canopyHalf,.84),top+.13,top+.27)) {
            wall.box(center-canopyHalf,center+canopyHalf,top+.13,top+.27,.84,profile.metal);
          }
          entryHalf=half+.12;
          entryAdded=true;
        }
      }
      windows(batch,wall,length,ground,roof,profile,limit,ringIndex===0&&profile!==commercial&&profile!==industrial&&height>6,entryHalf,allow,building.storeys,masonry);
    }
  }
}
