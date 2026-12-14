import {Color} from 'three';
import {clamp,vertex} from './terrain.js';

export const detailSeed = (x,n)=>{
  const sample=Math.sin(x*127.1+n*311.7)*43758.5453;
  return sample-Math.floor(sample);
};

const palette={
  bark:new Color('#68563f'), leaf:new Color('#476c3d'), softLeaf:new Color('#79935a'),
  metal:new Color('#58636a'), gravel:new Color('#c4bdaa'), wood:new Color('#8b6346'),
  paint:new Color('#eef0df'), lamp:new Color('#fff3bc'), water:new Color('#5b9aad'),
  concrete:new Color('#9a9b91'), shelter:new Color('#627883'), grass:new Color('#8b9864'),
};

export function terrainTint(shade,[x,n],rise) {
  const broad=Math.sin(x*.009+n*.014)*Math.cos(n*.012-x*.005);
  const fine=Math.cos(x*.061+n*.026)*Math.sin(n*.074-x*.012);
  return shade.multiplyScalar(1+broad*.092+fine*.028-clamp(rise,0,1)*.12);
}

function post(batch,[x,n],base,height,radius,shade,sides=5) {
  for (let i=0;i<sides;i++) {
    const a=i*Math.PI*2/sides, b=(i+1)*Math.PI*2/sides;
    const p=[x+Math.cos(a)*radius,n+Math.sin(a)*radius];
    const q=[x+Math.cos(b)*radius,n+Math.sin(b)*radius];
    batch.quad(vertex(p,base),vertex(q,base),vertex(q,base+height),vertex(p,base+height),shade);
    batch.triangle(vertex([x,n],base+height),vertex(p,base+height),vertex(q,base+height),shade);
  }
}

export function plant(batch,point,base,height,radius,seed,sides,trunk=true) {
  const [x,n]=point, conifer=trunk&&seed<.29;
  const shade=palette.leaf.clone().lerp(palette.softLeaf,seed*.8);
  const dark=shade.clone().multiplyScalar(.77), light=shade.clone().multiplyScalar(1.08);
  if (trunk) post(batch,point,base,height*.65,Math.max(.13,radius*.1),palette.bark);
  const profile=conifer?[[.17,.17],[.37,1],[.64,.72],[.86,.40]]:[[.14,.16],[.38,.84],[.68,1],[.87,.64]];
  const phase=seed*Math.PI*2;
  const rings=profile.map(([y,r],row)=>Array.from({length:sides},(_,i)=>{
    const theta=i*Math.PI*2/sides+phase+row*.27;
    const spread=radius*r*(.78+detailSeed(i+seed,row+seed)*.4);
    return vertex([x+Math.cos(theta)*spread,n+Math.sin(theta)*spread],base+height*y);
  }));
  for (let i=0;i<sides;i++) {
    const next=(i+1)%sides;
    for (let row=1;row<rings.length;row++) {
      const lower=rings[row-1], upper=rings[row];
      batch.quad(lower[i],lower[next],upper[next],upper[i],row===1?dark:shade);
    }
    const top=rings.at(-1);
    batch.triangle(top[i],top[next],vertex([x+radius*.16,n],base+height),light);
  }
}

const pathWidths={path:1.8,track:3.1,pedestrian:4};
const roadWidths={motorway:20,trunk:15,primary:13,secondary:10,tertiary:8,minor:6,service:4.2,...pathWidths};

function footprint([x,n],[dx,dn],length,width,forward=0,lateral=0) {
  return [[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]].map(([s,t])=>{
    const a=s*length+forward,b=t*width+lateral;
    return [x+a*dx-b*dn,n+a*dn+b*dx];
  });
}

function box(batch,ring,base,height,shade) {
  const lower=ring.map(point=>vertex(point,base)), upper=ring.map(point=>vertex(point,base+height));
  batch.quad(...upper,shade);
  for (let i=0;i<4;i++) {
    const next=(i+1)%4;
    batch.quad(lower[i],lower[next],upper[next],upper[i],shade);
  }
}

function drapedPatch(batch,ring,surface,offset,shade) {
  surface.drape(ring,(a,b,c)=>{
    const at=point=>vertex(point,surface.sample(point)+offset);
    batch.triangle(at(a),at(b),at(c),shade);
  });
}

export function groundRoadIndex(roads) {
  const cell=36, bins=new Map(), broad=[];
  for (const {segment:[a,b],kind,bridge,ramp} of roads) {
    if (bridge||ramp) continue;
    const dx=b[0]-a[0],dn=b[1]-a[1],length=Math.hypot(dx,dn);
    if (length<.05) continue;
    const segment={a,dx,dn,length,kind,direction:[dx/length,dn/length],width:roadWidths[kind]??5};
    const west=Math.floor((Math.min(a[0],b[0])-16)/cell),east=Math.floor((Math.max(a[0],b[0])+16)/cell);
    const south=Math.floor((Math.min(a[1],b[1])-16)/cell),north=Math.floor((Math.max(a[1],b[1])+16)/cell);
    if ((east-west+1)*(north-south+1)>72) {
      broad.push(segment);
      continue;
    }
    for (let i=west;i<=east;i++) for (let j=south;j<=north;j++) {
      const key=`${i}:${j}`;
      if (!bins.has(key)) bins.set(key,[]);
      bins.get(key).push(segment);
    }
  }
  return ([x,n],maxDistance=16,accept,clearance=0)=>{
    const candidates=bins.get(`${Math.floor(x/cell)}:${Math.floor(n/cell)}`)??[];
    let nearest, best=maxDistance;
    for (const list of [candidates,broad]) for (const line of list) {
      if (accept&&!accept(line.kind)) continue;
      const {a,dx,dn,length}=line;
      const offset=clamp(((x-a[0])*dx+(n-a[1])*dn)/(length*length),0,1);
      const point=[a[0]+dx*offset,a[1]+dn*offset];
      const distance=Math.hypot(point[0]-x,point[1]-n);
      if (clearance&&distance<line.width/2+clearance) return true;
      if (distance>=best) continue;
      best=distance;
      nearest={...line,point,distance};
    }
    return clearance?false:nearest;
  };
}

function streetFixture(batch,kind,point,height,direction) {
  const rect=(length,width,along,across)=>footprint(point,direction,length,width,along,across);
  switch (kind) {
    case 'street_lamp':
    case 'street_lighting':
      post(batch,point,height,5.3,.08,palette.metal);
      box(batch,rect(.17,.85,0,.29),height+5.15,.15,palette.metal);
      box(batch,rect(.24,.31,0,.61),height+5.13,.038,palette.lamp);
      break;
    case 'bench':
      box(batch,rect(1.75,.48),height+.43,.11,palette.wood);
      box(batch,rect(1.75,.12,0,-.20),height+.55,.38,palette.wood);
      for (const offset of [-.66,.66]) box(batch,rect(.10,.41,offset),height,.43,palette.metal);
      break;
    case 'bus_stop':
      post(batch,point,height,2.75,.068,palette.metal);
      box(batch,rect(.35,.09),height+2.22,.42,palette.shelter);
      break;
    case 'waste_basket':
    case 'waste_disposal':
      post(batch,point,height,.80,.25,palette.metal,6);
      post(batch,point,height+.79,.045,.26,palette.concrete,6);
      break;
    case 'bollard':
      post(batch,point,height,.84,.085,palette.metal);
      post(batch,point,height+.71,.08,.087,palette.paint);
      break;
    case 'traffic_signals':
      post(batch,point,height,3.1,.075,palette.metal);
      box(batch,rect(.25,.28),height+2.2,.83,palette.metal);
      break;
    case 'fountain':
      post(batch,point,height,.42,1.17,palette.concrete,12);
      post(batch,point,height+.42,.025,1.04,palette.water,12);
      post(batch,point,height+.45,.65,.11,palette.concrete,7);
      break;
    case 'drinking_water':
      post(batch,point,height,.89,.13,palette.metal);
      box(batch,rect(.31,.25,.04),height+.88,.055,palette.concrete);
      box(batch,rect(.105,.078,.07),height+.935,.024,palette.water);
      break;
    case 'bicycle_parking':
      for (const gap of [-.56,0,.56]) {
        for (const along of [-.33,.33]) box(batch,rect(.048,.048,along,gap),height,.76,palette.metal);
        box(batch,rect(.71,.048,0,gap),height+.73,.055,palette.metal);
      }
      break;
    case 'playground':
      for (const along of [-.8,.8]) for (const across of [-.52,.52])
        box(batch,rect(.085,.085,along,across),height,2.23,palette.wood);
      box(batch,rect(1.69,.12),height+2.15,.12,palette.metal);
      for (const along of [-.44,.44]) {
        for (const offset of [-.13,.13])
          box(batch,rect(.016,.016,along+offset),height+.49,1.68,palette.metal);
        box(batch,rect(.33,.23,along),height+.46,.055,palette.wood);
      }
      break;
  }
}

export function addMappedDetail(features,roads,surface,layers,Batch,insideWater,insideBuilding,roadAt,resolution) {
  const street=new Batch(), parks=new Batch(), paths=new Batch(), boundaries=new Batch();
  const scale={sd:.55,hd:.7,fhd:.85,qhd:1,uhd:1.2,fuhd:1.45}[resolution]??1;
  let points=0, lines=0, pathEdges=0, boundarySteps=0;
  const greenFixtures=new Set(['bench','fountain','playground','drinking_water']);
  const streetFixtures=new Set(['street_lamp','street_lighting','bus_stop','waste_basket','waste_disposal','bollard','traffic_signals','bicycle_parking']);
  for (const {kind,point} of features.detailPoints??[]) {
    if (points>=5000*scale) break;
    if (!point||insideWater(point)||insideBuilding(point)) continue;
    const height=surface.sample(point);
    if (kind==='tree') {
      const size=5+detailSeed(...point)*5;
      plant(parks,point,height,size,size*.24,.39+detailSeed(...point)*.61,7);
    } else if (kind==='crossing') {
      const road=roadAt(point,7.5,kind=>!Object.hasOwn(pathWidths,kind));
      if (!road) continue;
      const width=Math.min(road.width-1,11);
      for (let offset=-width/2+.27;offset<width/2;offset+=.71)
        drapedPatch(street,footprint(road.point,road.direction,2.8,.31,0,offset),surface,.402,palette.paint);
    } else if (greenFixtures.has(kind)||streetFixtures.has(kind)) {
      const road=roadAt(point);
      const direction=road?.direction??[1,0];
      streetFixture(greenFixtures.has(kind)?parks:street,kind,point,height,direction);
    } else continue;
    points++;
  }
  for (const {kind,segment} of features.detailLines??[]) {
    if (boundarySteps>=6800*scale) break;
    if (!segment||!['fence','hedge','wall'].includes(kind)) continue;
    const [a,b]=segment, dx=b[0]-a[0],dn=b[1]-a[1],length=Math.hypot(dx,dn);
    if (length<.12) continue;
    const steps=Math.min(160,Math.ceil(length/(kind==='hedge'?1.55:3.3)));
    boundarySteps+=steps;
    const height=kind==='wall'?1.2:kind==='fence'?1.28:.85;
    const shade=kind==='hedge'?palette.leaf:kind==='wall'?palette.concrete:palette.metal;
    for (let i=0;i<=steps;i++) {
      const point=[a[0]+dx*i/steps,a[1]+dn*i/steps];
      if (insideWater(point)||insideBuilding(point)) continue;
      const y=surface.sample(point);
      if (kind==='hedge') plant(boundaries,point,y,height,.76,.55,5,false);
      else {
        if (kind==='fence') post(boundaries,point,y,height,.055,shade,4);
        if (i===steps) continue;
        const next=[a[0]+dx*(i+1)/steps,a[1]+dn*(i+1)/steps], nextY=surface.sample(next);
        if (kind==='wall') {
          boundaries.quad(vertex(point,y),vertex(next,nextY),vertex(next,nextY+height),vertex(point,y+height),shade);
        } else for (const h of [.45,1.06]) {
          boundaries.quad(vertex(point,y+h),vertex(next,nextY+h),vertex(next,nextY+h+.085),vertex(point,y+h+.085),shade);
        }
      }
    }
    lines++;
  }
  for (const {segment:[a,b],kind,bridge,ramp} of roads) {
    if (pathEdges>=6500*scale) break;
    if (!Object.hasOwn(pathWidths,kind)||bridge||ramp) continue;
    const dx=b[0]-a[0],dn=b[1]-a[1],length=Math.hypot(dx,dn);
    if (length<1.8) continue;
    const point=[(a[0]+b[0])/2,(a[1]+b[1])/2],direction=[dx/length,dn/length];
    if (insideWater(point)) continue;
    for (const side of [-1,1]) {
      const offset=side*(pathWidths[kind]/2-.1);
      drapedPatch(paths,footprint(point,direction,length-Math.min(1.2,length*.28),.12,0,offset),
        surface,kind==='pedestrian'?.345:.285,palette.gravel);
    }
    pathEdges++;
  }
  street.add(layers.roads,'Mapped street fixtures and crossings');
  parks.add(layers.green,'Mapped trees and park fixtures');
  paths.add(layers.roads,'Path edging derived from mapped paths');
  boundaries.add(layers.green,'Mapped fences, hedges and walls');
  return {points,lines,pathEdges};
}

export function addUnderstory(data,surface,layer,Batch,insideGreen,insideWater,insideBuilding,roadAt) {
  if (!data.features.green.length) return;
  const plants=new Batch();
  const step=Math.max(7,Math.sqrt(data.width*data.depth/4900),Math.max(data.width,data.depth)/120);
  for (let x=-data.width/2+step/2;x<data.width/2;x+=step) {
    for (let n=-data.depth/2+step/2;n<data.depth/2;n+=step) {
      const seed=detailSeed(x,n);
      const point=[x+(seed-.5)*step*.7,n+(detailSeed(n+7,x)-.5)*step*.7];
      if (!insideGreen(point)||insideWater(point)||insideBuilding(point)||roadAt(point,16,null,1.15)) continue;
      const y=surface.sample(point);
      if (seed>.48) plant(plants,point,y,.6+seed*.65,.63+seed*.5,seed,5,false);
      else for (let blade=0;blade<4;blade++) {
        const angle=seed*6+blade*Math.PI/2, tip=.2+detailSeed(seed,blade)*.31;
        const dx=Math.cos(angle),dn=Math.sin(angle);
        plants.triangle(vertex([point[0]-.15*dn,point[1]+.15*dx],y),
          vertex([point[0]+.15*dn,point[1]-.15*dx],y),
          vertex([point[0]+.21*dx,point[1]+.21*dn],y+tip),palette.grass);
      }
    }
  }
  plants.add(layer,'Procedural park shrubs and grasses');
}
