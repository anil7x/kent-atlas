import {close,divisions,lot,mix,quadPoint} from './cityGeometry.js';
import {clamp} from './terrain.js';

const length=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const bell=(x,y,rx,ry)=>Math.exp(-((x/rx)**2+(y/ry)**2));

const outlines={
  slab:[[0,0],[1,0],[1,1],[0,1]],
  corner:[[0,0],[1,0],[1,.58],[.58,.58],[.58,1],[0,1]],
  chamfer:[[.12,0],[.82,0],[1,.16],[1,.86],[.86,1],[.12,1],[0,.86],[0,.14]],
  round:Array.from({length:16},(_,i)=>[.5+.5*Math.cos(i*Math.PI/8),.5+.5*Math.sin(i*Math.PI/8)]),
};

function footprints(block,x0,y0,x1,y1,shape) {
  return close(outlines[shape].map(([x,y])=>quadPoint(block,x0+(x1-x0)*x,y0+(y1-y0)*y)));
}

// Each bank has its own street bearings. The outline and the waterfront
// streets use the same cross-sections so the quays follow the actual water.
export function createHarborCity(generatedMap,rng,grid,mapDetail) {
  const {area,kind}=generatedMap, coast=kind==='coast';
  const width=Math.sqrt(area*1e6*(1.24+rng()*.17)),depth=area*1e6/width;
  const features={buildings:[],roads:[],water:[],waterways:[],green:[],detailPoints:[]};
  const phase=rng()*6.28, bend=.028+rng()*.023, channel=(coast?.18:.12)+rng()*.025;
  const westWidth=.66+rng()*.06;
  const downtown=.57+rng()*.2, uptown=.23+rng()*.18;
  const rows=clamp(Math.round(depth/86),6,56), levels=divisions(rows,rng);
  const roadScale=clamp(depth/560,.13,1);
  const setback=Math.min(13*roadScale,depth*.017);
  const setbacks={x:setback/width,y:setback/depth};
  const xy=(x,y)=>[(x-.5)*width,(y-.5)*depth];
  function road(a,b,major=false,bridge=false) {
    features.roads.push({segment:[a,b],kind:major?'primary':'minor',width:(major?14:7)*roadScale,
      lanes:major?4:2,bridge,layer:bridge?1:0,...(bridge?{harborSpan:true}:{})});
  }
  function bankPoint(east,u,v) {
    const near=westWidth+bend*Math.sin(5*v+phase)-.046*Math.cos(v*3);
    const far=near+channel+.025*Math.cos(5*v+phase);
    const front=east?.38+.11*Math.cos(u*3.2+phase*.25):
      .09+.19*(u-.66)**2*3+.03*Math.cos(u*7+phase);
    const x=east?far+(1-far)*u:near*u;
    const y=front+(1-front)*v;
    const fan=Math.sin(Math.PI*u)*Math.sin(Math.PI*v);
    return xy(x+fan*(east?-.022:.047)*Math.cos(5*v+phase),
      y+fan*(east?.043:.06)*Math.sin(4*u+phase));
  }
  function bank(east) {
    const cols=clamp(Math.round(width*(east?1-westWidth-channel:westWidth)/108),east?3:6,east?18:48);
    const columns=divisions(cols,rng);
    const front=columns.map(u=>bankPoint(east,u,0));
    const edge=levels.map(v=>bankPoint(east,east?0:1,v));
    const nodes=levels.map(v=>columns.map(u=>bankPoint(east,
      east?setbacks.x*4+(1-setbacks.x*4)*u:u*(1-setbacks.x*1.5),
      setbacks.y*1.7+(1-setbacks.y*1.7)*v)));
    return {east,cols,columns,front,edge,nodes};
  }
  const west=bank(false),east=bank(true);
  function quay(bank) {
    const front=[];
    for(let i=0;i<bank.front.length-1;i++) {
      const a=bank.front[i],b=bank.front[i+1];
      front.push(a);
      if(width<450||i%3!==1) continue;
      const len=length(a,b),reach=Math.min(67,depth*.036,len*.64);
      const middle=mix(a,b,.48),radius=Math.min(9,len*.13)/len;
      const left=mix(a,b,.48-radius),right=mix(a,b,.48+radius);
      const dx=(b[1]-a[1])*reach/len,dy=-(b[0]-a[0])*reach/len;
      front.push(left,[left[0]+dx,left[1]+dy],[right[0]+dx,right[1]+dy],right);
      const promenade=mix(bank.nodes[0][i],bank.nodes[0][i+1],.48);
      features.roads.push({segment:[promenade,[middle[0]+dx*.92,middle[1]+dy*.92]],kind:'path',width:2.8,lanes:1,layer:0});
    }
    return [...front,bank.front.at(-1)];
  }
  // One continuous water surface winds around both land masses.
  const sea=[xy(0,0),xy(1,0),...quay(east).reverse(),...east.edge.slice(1),
    ...west.edge.slice().reverse(),...quay(west).slice(0,-1).reverse()];
  features.water.push({kind:'ocean',rings:[close(sea)]});

  const crossings=[Math.max(2,Math.round(rows*(.44+rng()*.08))),Math.min(rows-1,Math.round(rows*(.79+rng()*.08)))];
  function develop(bank) {
    const {east,cols,columns,nodes}=bank;
    const diagonalStart=Math.floor(cols*.15);
    const avenue=Math.round(cols*(east?.46:downtown));
    for(let j=0;j<rows;j++) for(let i=0;i<cols;i++) {
      road(nodes[j][i],nodes[j][i+1],crossings.includes(j)||j===0);
    }
    for(let j=0;j<rows;j++) for(let i=0;i<=cols;i++) {
      if(east?i<cols:i>0) road(nodes[j][i],nodes[j+1][i],i===avenue||i===(east?0:cols));
    }
    for(let j=0;j<rows;j++) for(let i=0;i<cols;i++) {
      const block=[nodes[j][i],nodes[j][i+1],nodes[j+1][i+1],nodes[j+1][i]];
      const u=(columns[i]+columns[i+1])*.5,v=(levels[j]+levels[j+1])*.5;
      const core=east?.48*bell(u-.33,v-.5,.36,.27):
        Math.max(bell(u-downtown,v-.12,.22,.17),.63*bell(u-uptown,v-.69,.18,.17));
      const signature=!east&&i===avenue&&j===Math.max(0,Math.floor(rows*.11));
      const diagonal=!east&&i===diagonalStart+j&&j>0&&j<rows*.78;
      if(diagonal) road(block[0],block[2],true);
      const park=!signature&&!diagonal&&((!east&&j===0&&i<=2)||
        (east&&j===0&&i===0)||rng()<.019);
      if(park) {
        features.green.push({kind:'park',rings:[lot(block,.085,.095,.915,.905,.065)]});
        continue;
      }
      const bw=Math.min(length(block[0],block[1]),length(block[3],block[2]));
      const bh=Math.min(length(block[0],block[3]),length(block[1],block[2]));
      const mx=clamp(8.2*roadScale/bw,.035,.25),my=clamp(8.2*roadScale/bh,.035,.25);
      const towerBlock=!diagonal&&(signature||rng()<core*.88);
      const nx=towerBlock?(bw>82&&!signature?2:1):clamp(Math.round(bw/(east?26:24)),1,7);
      const ny=towerBlock?(bh>112&&!signature?2:1):clamp(Math.round(bh/(east?31:35)),1,4);
      const parcels=divisions(nx,rng),strips=divisions(ny,rng);
      for(let k=0;k<ny;k++) for(let l=0;l<nx;l++) {
        const x0=mx+parcels[l]*(1-2*mx)+.011/nx,x1=mx+parcels[l+1]*(1-2*mx)-.011/nx;
        const y0=my+strips[k]*(1-2*my)+.025/ny,y1=my+strips[k+1]*(1-2*my)-.025/ny;
        // Reserve the diagonal avenue, including its carriageway width.
        const diagonalMargin=8*roadScale*Math.hypot(1/bw,1/bh);
        if(diagonal&&x0-y1<diagonalMargin&&x1-y0>-diagonalMargin) continue;
        const tower=towerBlock&&((l===0&&k===0)||rng()<.22),pick=rng();
        const shape=tower?(pick<.18?'round':pick<.68?'chamfer':'slab'):
          pick<.25?'corner':pick<.33?'chamfer':'slab';
        const rings=[footprints(block,x0,y0,x1,y1,shape)];
        const frontage=Math.min((x1-x0)*bw,(y1-y0)*bh);
        const stories=2+Math.floor(rng()*5+core*(3+rng()*6)+(!east&&i===avenue?2:0));
        const height=tower?Math.min(signature?320:55+core*(90+rng()*135),frontage*8,depth*.24):
          Math.min(stories*3.2,Math.max(4,frontage*3));
        features.buildings.push({rings,kind:tower?'office':'apartments',height,minHeight:0,
          ...(tower?{towerSetbacks:pick<.36?[.15,.84]:pick<.72?[.26,.88]:[.13]}:{})});
      }
    }
  }
  develop(west);develop(east);
  if(width<=20000) for(const row of crossings) road(west.nodes[row].at(-1),east.nodes[row][0],true,true);
  const relief=Math.min(15,depth*.006),values=[];
  for(let j=0;j<grid;j++) for(let i=0;i<grid;i++) {
    const x=i/(grid-1),y=j/(grid-1);
    values.push(1.6+relief*y*(.5+.27*Math.sin(x*6+phase)+.18*Math.cos(y*7-phase)));
  }
  return {generatedMap,area,width,depth,mapDetail,features,warnings:[],
    terrain:{columns:grid,rows:grid,values,min:Math.min(...values),max:Math.max(...values),available:true}};
}
