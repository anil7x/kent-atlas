import {Batch,ChunkedBatch,polygonTop} from './meshBatch.js';
import * as T from 'three';
import { containsPoint } from './geo.js';
import {clamp,terrainAtSeaLevel,terrainSurface,terrainWithoutSpikes,vertex} from './terrain.js';
import {ribbonSurface,roadDetails,prepareRoadLayout} from './roads.js';
import {ringOf,triangles} from './footprints.js';
import {shoreline} from './waterSurface.js';
import {addBuildings,measureBuildings} from './buildings.js';
import {mappedLandmarks} from './minarets.js';
import {buildingDetailClearance} from './buildingDetailClearance.js';
import {VERSION} from './version.js';
import {MAP_DETAILS} from './plans.js';
import {QUALITY,terrainAtQuality} from './quality.js';
import {bridgePlan,addBridges} from './bridges.js';
import {addTunnels,prepareTunnelPortals} from './tunnels.js';
import {auditInfrastructure} from './infrastructureQA.js';
import {detailSeed as random,terrainTint,plant,groundRoadIndex,addMappedDetail,addUnderstory} from './sceneDetail.js';

export const LAYER_NAMES = {terrain:'Arazi',buildings:'Binalar',roads:'Yollar',bridges:'Köprüler',water:'Su alanları',green:'Ağaçlar ve yeşil alanlar'};
const colors = {
  soil:new T.Color('#a19988'), low:new T.Color('#b9bfb4'), high:new T.Color('#d2d4cf'),
  shallow:new T.Color('#557787'), water:new T.Color('#366f8e'), grass:new T.Color('#89a076'),
  wood:new T.Color('#69845d'), road:new T.Color('#545c64'), walk:new T.Color('#8b9398'),
  bark:new T.Color('#74634a'), leaf:new T.Color('#59774d'),
};

export function heightField(data) {
  return terrainSurface(data).sample;
}

function indexPolygons(features,step=120) {
  const boxes = new Map();
  for (const feature of features) {
    const {rings}=feature;
    const outer = rings[0];
    const bounds = outer.reduce(([w,s,e,n],[x,y])=>[Math.min(w,x),Math.min(s,y),Math.max(e,x),Math.max(n,y)],
      [Infinity,Infinity,-Infinity,-Infinity]);
    const entry = {feature,rings,bounds};
    for (let i=Math.floor(bounds[0]/step); i<=Math.floor(bounds[2]/step); i++) {
      for (let j=Math.floor(bounds[1]/step); j<=Math.floor(bounds[3]/step); j++) {
        const key=i+':'+j;
        if (!boxes.has(key)) boxes.set(key,[]);
        boxes.get(key).push(entry);
      }
    }
  }
  return ([x,y],accept)=> (boxes.get(Math.floor(x/step)+':'+Math.floor(y/step)) ?? [])
    .some(({feature,rings,bounds:[w,s,e,n]})=>x>=w&&x<=e&&y>=s&&y<=n&&
      (!accept||accept(feature))&&containsPoint([x,y],rings));
}

function terrainMesh(data, layer, surface, hydro, tunnelDesign, proQuality) {
  const {width,depth,terrain} = data;
  const {columns,rows,min,max} = terrain;
  const vertices=[], shades=[], indices=[];
  const coastal=new Batch();
  const cutTerrain=hydro.patches.length||tunnelDesign.portals.size;
  const {point,sample:terrainHeight,heights}=surface;
  function addCoastTriangle(a,b,c) {
    const pieces=hydro.cut([ringOf([a,b,c])]).flatMap(tunnelDesign.cut);
    for(const rings of pieces) triangles(rings,(p,q,r)=>{
      const y=(terrainHeight(p)+terrainHeight(q)+terrainHeight(r))/3;
      const shade=colors.low.clone().lerp(colors.high,clamp((y+min)/Math.max(140,max),0,1));
      if(proQuality) terrainTint(shade,p,0);
      coastal.triangle(...[p,q,r].map(vertexAt=>vertex(vertexAt,terrainHeight(vertexAt))),shade);
    });
  }
  for (let j=0;j<rows;j++) for (let i=0;i<columns;i++) {
    const p=point(i,j), hasNextCell=i+1<columns&&j+1<rows;
    if(cutTerrain) {
      if(hasNextCell) {
        const q=point(i+1,j),r=point(i+1,j+1),s=point(i,j+1);
        addCoastTriangle(p,q,r);addCoastTriangle(p,r,s);
      }
      continue;
    }
    const y=heights(i,j);
    vertices.push(...vertex(p,y));
    const shade=colors.low.clone().lerp(colors.high,clamp((y+min)/Math.max(140,max),0,1));
    if(proQuality) {
      const riseX=Math.abs(heights(Math.min(i+1,columns-1),j)-heights(Math.max(i-1,0),j))/(width/(columns-1));
      const riseN=Math.abs(heights(i,Math.min(j+1,rows-1))-heights(i,Math.max(j-1,0)))/(depth/(rows-1));
      terrainTint(shade,p,Math.hypot(riseX,riseN)*.75);
    }
    shades.push(shade.r,shade.g,shade.b);
    if(hasNextCell) {
      const a=j*columns+i,b=a+1,c=a+columns,d=c+1;
      indices.push(a,b,d,a,d,c);
    }
  }
  if(!cutTerrain) {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    geometry.setAttribute('color',new T.Float32BufferAttribute(shades,3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const ground = new T.Mesh(geometry,new T.MeshStandardMaterial({vertexColors:true,roughness:.95}));
    ground.name='Elevation grid';
    layer.add(ground);
  } else coastal.add(layer,'Elevation grid');
  const rim = new Batch();
  const bottom = -clamp(Math.min(width,depth)*.005,1,16);
  const edge = (count,a,b)=> {
    for (let i=1;i<count;i++) {
      const p=a(i-1),q=a(i);
      const height=point=>hydro.levelAt([clamp(point[0],-width/2+.02,width/2-.02),clamp(point[1],-depth/2+.02,depth/2-.02)])??terrainHeight(point);
      rim.quad(vertex(p,height(p)),vertex(q,height(q)),vertex(q,bottom),vertex(p,bottom),b);
    }
  };
  edge(columns,i=>point(i,0),colors.soil);
  edge(columns,i=>point(i,rows-1),colors.soil);
  edge(rows,i=>point(0,i),colors.soil);
  edge(rows,i=>point(columns-1,i),colors.soil);
  rim.quad(vertex(point(0,0),bottom),vertex(point(0,rows-1),bottom),vertex(point(columns-1,rows-1),bottom),
    vertex(point(columns-1,0),bottom),colors.soil);
  rim.add(layer,'Terrain base');
  const bank=new Batch();
  for(const {rings,level} of hydro.patches) for(const ring of rings) for(let i=1;i<ring.length;i++) {
    const a=ring[i-1], b=ring[i], length=Math.hypot(b[0]-a[0],b[1]-a[1]);
    if(length<.04) continue;
    const dx=(b[1]-a[1])/length*.025, dy=(a[0]-b[0])/length*.025;
    const x=(a[0]+b[0])*.5,y=(a[1]+b[1])*.5;
    if(hydro.levelAt([x+dx,y+dy])!==undefined&&hydro.levelAt([x-dx,y-dy])!==undefined) continue;
    if(Math.abs(x)>width/2-.02||Math.abs(y)>depth/2-.02) continue;
    const profile=surface.edgeProfile(a,b);
    for(let j=1;j<profile.length;j++) {
      const p=profile[j-1],q=profile[j];
      if(Math.max(Math.abs(p.height-level),Math.abs(q.height-level))<.02) continue;
      bank.quad(vertex(p.point,p.height),vertex(q.point,q.height),vertex(q.point,level),vertex(p.point,level),colors.soil);
    }
  }
  bank.add(layer,'Shoreline banks');
}

function ribbons(features, layer, surface, isWater,seaLevel,layout) {
  const batch = new ChunkedBatch();
  ribbonSurface(features,surface,batch,colors,isWater,seaLevel,layout);
  batch.add(layer,isWater?'Waterways':'Road network',isWater?.56:.99);
}

function water(hydro,layer) {
  const batch = new Batch();
  for (const {rings,level} of hydro.patches) {
    polygonTop(batch,rings,()=>level,colors.water);
  }
  batch.add(layer,'Water surfaces',.43);
}

function vegetation(data,surface,layer,insideWater,hasBuilding,quality,proQuality,mapStep,roadAt,hydro,tunnelDesign) {
  const {green} = data.features;
  const height=surface.sample;
  const coverage = new Batch(), trees = new Batch();
  const wooded = feature=>['wood','forest','orchard'].includes(feature.kind);
  for (const feature of green) {
    const forest=wooded(feature);
    for(const rings of hydro.cut(feature.rings).flatMap(tunnelDesign.cut)) polygonTop(coverage,rings,p=>height(p)+(forest?.1:.06),forest?colors.wood:colors.grass,surface.drape);
  }
  coverage.add(layer,'Mapped vegetation areas');
  const contains = indexPolygons(green.filter(wooded),mapStep);
  const spacing = Math.max(8,Math.sqrt(data.width*data.depth/11500),Math.max(data.width,data.depth)/470)*quality.trees;
  const sides=quality.treeSides, detail=proQuality?new Batch():null;
  const detailedRatio=Math.min(1,4200*spacing**2/(data.width*data.depth));
  let count=0, detailed=0;
  for (let x=-data.width/2+spacing/2;x<data.width/2;x+=spacing) {
    for (let n=-data.depth/2+spacing/2;n<data.depth/2;n+=spacing) {
      const seed=random(x,n), seed2=random(n+7,x);
      const point=[x+(seed-.5)*spacing*.8,n+(seed2-.5)*spacing*.8];
      if (!contains(point)||insideWater(point)||hasBuilding(point)||(proQuality&&roadAt(point,16,null,.85))) continue;
      const [xx,nn]=point, y=height(point), size=4.8+seed*6.3, radius=size*(.23+.085*seed2);
      count++;
      if (detail&&detailed<3600&&seed2<detailedRatio) {
        plant(detail,point,y,size,radius,seed,Math.min(8,Math.max(6,sides)));
        detailed++;
        continue;
      }
      const center=[xx,y+size,-nn], leaf=colors.leaf.clone().lerp(colors.grass,seed*.53);
      const ring=Array.from({length:sides},(_,i)=>{
        const angle=i*Math.PI*2/sides;
        return [xx+Math.cos(angle)*radius,y+size*.56,-nn+Math.sin(angle)*radius];
      });
      for (let i=0;i<sides;i++) {
        trees.triangle(ring[i],ring[(i+1)%sides],center,leaf);
        trees.triangle(ring[(i+1)%sides],ring[i],[xx,y+size*.30,-nn],leaf);
      }
      trees.quad([xx-.24,y,-nn],[xx+.24,y,-nn],[xx+.24,y+size*.42,-nn],[xx-.24,y+size*.42,-nn],colors.bark);
      trees.quad([xx,y,-nn-.24],[xx,y,-nn+.24],[xx,y+size*.42,-nn+.24],[xx,y+size*.42,-nn-.24],colors.bark);
    }
  }
  trees.add(layer,'Procedural woodland trees');
  detail?.add(layer,'Procedural detailed woodland trees');
  return count;
}

export function makeModel(source, level='high', options={}) {
  const key=Object.hasOwn(QUALITY,level)?level:'high', baseQuality=QUALITY[key];
  const {superDrawing=false,proQuality=false}=options;
  const resolution=typeof options.resolution==='string'?options.resolution.toLowerCase():'hd';
  const requestedDetail=options.mapDetail??source.mapDetail;
  const mapDetail=Object.hasOwn(MAP_DETAILS,requestedDetail)?requestedDetail:'normal';
  const detail=MAP_DETAILS[mapDetail];
  const quality={...baseQuality,trees:baseQuality.trees*detail.trees,treeSides:Math.max(3,baseQuality.treeSides+detail.treeSides)};
  const f=source.features, mapStep=Math.max(120,Math.max(source.width,source.depth)/95);
  const oceans=f.water.filter(feature=>feature.kind==='ocean');
  const landscape=oceans.length?terrainAtSeaLevel(source,indexPolygons(oceans,mapStep)):source;
  const data=terrainAtQuality(terrainWithoutSpikes(landscape),quality.grid);
  const model = new T.Group(), layers = {};
  const {generatedMap}=source;
  model.name=generatedMap?'Kent Atlasi · Generated map':'Kent Atlasi · GIS scene';
  model.userData={release:VERSION,quality:key,coordinateSystem:generatedMap?'Local metres / Y up':'WGS84, local metre offsets / X east, Y up, -Z north',
    resolution,mapDetailLevel:mapDetail,superDrawing,proQuality,
    elevationDatumOffsetMetres:data.terrain.min,
    ...(generatedMap?{generatedMap,areaKm2:data.area}:{origin:data.origin,bounds:data.bounds,
    attribution:'© OpenStreetMap contributors (ODbL), OpenMapTiles, OpenFreeMap; Mapzen Terrain Tiles / AWS Open Data',
    sourceLinks:['https://www.openstreetmap.org/copyright','https://registry.opendata.aws/terrain-tiles/']})};
  for (const [key,name] of Object.entries(LAYER_NAMES)) {
    layers[key]=new T.Group(); layers[key].name=name; model.add(layers[key]);
  }
  const insideWater=indexPolygons(f.water,mapStep);
  const hasBuilding=indexPolygons(f.buildings,mapStep);
  const surface=terrainSurface(data),seaLevel=-data.terrain.min;
  const hydro=shoreline(f.water,surface,seaLevel,mapStep);
  const plan=bridgePlan(data,surface,hydro.levelAt);
  const roadAt=superDrawing||proQuality?groundRoadIndex(plan.roads):null;
  const buildings=measureBuildings(generatedMap?plan.buildings:mappedLandmarks(plan.buildings,source.bounds),surface);
  const tunnelDesign=prepareTunnelPortals(plan,surface,buildings,f.water,mapStep);
  const unavailableGround=point=>insideWater(point)||tunnelDesign.contains(point);
  const layout=prepareRoadLayout(plan.roads,{water:f.water,buildings:buildings.filter(b=>!b.elevated),step:mapStep});
  const waterways=prepareRoadLayout(f.waterways,{water:f.water,step:mapStep,isWater:true});
  terrainMesh(data,layers.terrain,surface,hydro,tunnelDesign,proQuality);
  water(hydro,layers.water);
  ribbons(f.waterways,layers.water,surface,true,seaLevel,waterways);
  const trees=vegetation(data,surface,layers.green,unavailableGround,hasBuilding,quality,proQuality,mapStep,roadAt,hydro,tunnelDesign);
  ribbons(plan.roads,layers.roads,surface,false,seaLevel,layout);
  addTunnels(surface,layers.roads,Batch,tunnelDesign);
  if(quality.detailed) {
    const markings=new Batch();
    roadDetails(plan.roads,surface,markings,quality.extra,layout);
    markings.add(layers.roads,'Road markings and curbs');
  }
  if (superDrawing) {
    model.userData.mapDetail=addMappedDetail(f,plan.roads,surface,layers,Batch,unavailableGround,hasBuilding,roadAt,resolution);
  }
  if (proQuality) {
    const insideGreen=indexPolygons(f.green,mapStep);
    const canGrow=point=>insideGreen(point,feature=>feature.kind!=='pitch'&&feature.kind!=='playground');
    addUnderstory(data,surface,layers.green,Batch,canGrow,unavailableGround,hasBuilding,roadAt);
  }
  const bridges=addBridges(plan,surface,quality,layers.bridges,Batch,buildings);
  const grounding=indexPolygons(buildings.filter(feature=>!feature.elevated),mapStep);
  const hasSupport=(point,base)=>grounding(point,building=>building.roof>=base-.35);
  const clearBelow=foot=>!layout.occupies(foot)&&(!plan.deckOccupies||!plan.deckOccupies(foot));
  const maxClearance=mapDetail==='max'?buildingDetailClearance(plan.bounds,buildings,layers.bridges,surface,layout):undefined;
  addBuildings(buildings,surface,layers.buildings,Batch,polygonTop,hasSupport,quality,clearBelow,maxClearance);
  model.userData.infrastructure=auditInfrastructure({source,layers,plan,roads:layout.stats,hydro:hydro.stats,tunnels:tunnelDesign.stats()});
  return {model,layers,trees,bridges,buildingCount:plan.buildings.length,bridgeAxis:plan.plans[0]?.u,
    elevationSpan:data.terrain.max-data.terrain.min};
}
