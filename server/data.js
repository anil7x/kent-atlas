import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import { PNG } from 'pngjs';
import polygonClipping from 'polygon-clipping';
import { areaKm2, clipSegment, frame, rectRing, tileBounds, tileXY, tilesFor, validateBounds, OVERVIEW_WARNING } from '../src/geo.js';
import {MAP_DETAILS} from '../src/plans.js';

const TILE_INFO = 'https://tiles.openfreemap.org/planet';
const TERRAIN = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const RESOLUTIONS = {
  sd:   {grid:33, wideGrid:47, terrainZoom:11, terrainTiles:14, vectorTiles:24, lineTolerance:2.8, points:400},
  hd:   {grid:65, wideGrid:93, terrainZoom:12, terrainTiles:30, vectorTiles:40, lineTolerance:1.35, points:650},
  fhd:  {grid:81, wideGrid:105, terrainZoom:13, terrainTiles:34, vectorTiles:48, lineTolerance:.65, points:900},
  qhd:  {grid:97, wideGrid:121, terrainZoom:14, terrainTiles:38, vectorTiles:56, lineTolerance:.32, points:1200},
  uhd:  {grid:129, wideGrid:145, terrainZoom:15, terrainTiles:44, vectorTiles:64, lineTolerance:.13, points:1600},
  fuhd: {grid:161, wideGrid:177, terrainZoom:15, terrainTiles:54, vectorTiles:72, lineTolerance:0, points:2200},
};
const STYLES = new Map([['building','buildings'],['transportation','roads'],['water','water'],
  ['waterway','waterways'],['landcover','green'],['landuse','green']]);

function memoize(limit, ttl, loader, cacheable=()=>true) {
  const cache = new Map();
  return (...args) => {
    const key = JSON.stringify(args), now = Date.now();
    const hit = cache.get(key);
    if (hit && hit.expires > now) return hit.value;
    cache.delete(key);
    const value = Promise.resolve().then(() => loader(...args));
    cache.set(key, {value, expires: now + ttl});
    if (cache.size > limit) cache.delete(cache.keys().next().value);
    const forget=()=>{if(cache.get(key)?.value===value) cache.delete(key);};
    value.then(result=>{if(!cacheable(result)) forget();},forget);
    return value;
  };
}

async function get(url, options = {}) {
  const response = await fetch(url, {signal: AbortSignal.timeout(15000), ...options});
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status} (${new URL(url).hostname})`);
    error.status = response.status;
    throw error;
  }
  return response;
}

const tileTemplate = memoize(1, 3600000, async () => {
  const { tiles } = await (await get(TILE_INFO)).json();
  return tiles[0];
});

const vectorTile = memoize(150, 3600000, async (template, z, x, y) => {
  const url = template.replace('{z}',z).replace('{x}',x).replace('{y}',y);
  return new VectorTile(new Pbf(new Uint8Array(await (await get(url)).arrayBuffer())));
});

const demTile = memoize(120, 3600000, async (z, x, y) => {
  const response = await get(`${TERRAIN}/${z}/${x}/${y}.png`);
  return PNG.sync.read(Buffer.from(await response.arrayBuffer()));
});

let searchQueue = Promise.resolve(), searchStarted = 0;
export const search = memoize(256, 3600000, query => {
  const task = searchQueue.then(async () => {
    await new Promise(resolve => setTimeout(resolve, Math.max(0, 1100 - (Date.now() - searchStarted))));
    searchStarted = Date.now();
    const params = new URLSearchParams({q:query, format:'jsonv2', limit:'5', 'accept-language':'tr,en'});
    const options = {headers:{'User-Agent':'KentAtlasi/1.0 (local interactive map and terrain viewer)'}};
    const items = await (await get(`https://nominatim.openstreetmap.org/search?${params}`, options)).json();
    return items.map(item => ({name:item.display_name, lon:Number(item.lon), lat:Number(item.lat),
      bounds:[Number(item.boundingbox[2]), Number(item.boundingbox[0]),
        Number(item.boundingbox[3]), Number(item.boundingbox[1])]}));
  });
  searchQueue = task.catch(() => null);
  return task;
});

function intersection(a, b) {
  return [Math.max(a[0],b[0]), Math.max(a[1],b[1]), Math.min(a[2],b[2]), Math.min(a[3],b[3])];
}

function tileCoverage(bounds, zoom, limit) {
  let tiles = tilesFor(bounds,zoom,limit+1);
  while (zoom>0 && tiles.length>limit) tiles = tilesFor(bounds,--zoom,limit+1);
  return {zoom,tiles};
}

async function inBatches(items, load) {
  const results = [];
  for (let i=0; i<items.length; i+=8) results.push(...await Promise.all(items.slice(i,i+8).map(load)));
  return results;
}

const quantize = v => Math.round(v*100)/100;
const LAND_CLASSES = new Set(['wood','forest','park','grass','grassland','meadow','cemetery','garden','recreation_ground','village_green','orchard']);
const LAND_DETAILS = new Set(['scrub','flowerbed','shrubbery','allotments','plant_nursery','pitch','playground']);
const ROAD_CLASSES = new Set(['motorway','trunk','primary','secondary','tertiary','minor','service','track','path','pedestrian','living_street','busway','bus_guideway','raceway']);
const SMALL_POIS = new Set(['bicycle_parking','crossing','street_lamp','waste_basket']);
const ENVIRONMENT_POIS = new Set(['bench','bus_stop','drinking_water','fountain','playground','tree']);

function withinBounds([x,y], [w,s,e,n]) {
  return x>=w && x<=e && y>=s && y<=n;
}

function simplifyPath(path, tolerance, xy, bounds, shared) {
  if (tolerance===0 || path.length<3) return path;
  const points = path.map(xy);
  const [w,s,e,n] = bounds;
  const inside = path.map(([x,y])=>x>w && x<e && y>s && y<n);
  const keep = new Uint8Array(points.length);
  const last = points.length-1;
  const ranges = [];
  keep[0] = keep[last] = 1;
  let anchor = 0;
  for (let i=1; i<last; i++) {
    if (inside[i-1] && inside[i] && inside[i+1] && !shared.has(path[i].join(','))) continue;
    // Keep junctions and the original segments that cross tile or selection edges.
    keep[i] = 1;
    if (i>anchor+1) ranges.push([anchor,i]);
    anchor = i;
  }
  if (last>anchor+1) ranges.push([anchor,last]);
  while (ranges.length) {
    const [first,end] = ranges.pop();
    const [x,n] = points[first];
    const dx=points[end][0]-x, dn=points[end][1]-n, length=dx*dx+dn*dn;
    let farthest = -1, maxDistance = tolerance*tolerance;
    for (let i=first+1; i<end; i++) {
      const tx=points[i][0]-x, tn=points[i][1]-n;
      const progress = length ? Math.max(0,Math.min(1,(tx*dx+tn*dn)/length)) : 0;
      const distance = (tx-progress*dx)**2+(tn-progress*dn)**2;
      if (distance>maxDistance) {
        farthest = i;
        maxDistance = distance;
      }
    }
    if (farthest!==-1) {
      keep[farthest] = 1;
      ranges.push([first,farthest],[farthest,end]);
    }
  }
  return path.filter((_,i)=>keep[i]);
}

function collectDetailPoints(source, {zoom,x,y}, bounds, points, {superDrawing,proQuality}) {
  if (!source || (!superDrawing && !proQuality)) return;
  for (let i=0; i<source.length; i++) {
    const item = source.feature(i);
    const p = item.properties;
    const kind = p.subclass || p.class;
    if (item.type!==1 || Number(p.indoor)===1 || Number(p.layer)<0) continue;
    if (!(superDrawing && SMALL_POIS.has(kind)) && !(proQuality && ENVIRONMENT_POIS.has(kind))) continue;
    const geo = item.toGeoJSON(x,y,zoom).geometry;
    for (const point of geo.type==='MultiPoint' ? geo.coordinates : [geo.coordinates]) {
      if (withinBounds(point,bounds)) points.push({kind,point});
    }
  }
}

function outsideNativeTiles(segment,boxes) {
  let pieces=[segment];
  for(const box of boxes) {
    pieces=pieces.flatMap(([a,b])=>{
      const hit=clipSegment(a,b,box);
      if(!hit) return [[a,b]];
      const [p,q]=hit,remaining=[];
      if(Math.hypot(a[0]-p[0],a[1]-p[1])>1e-10) remaining.push([a,p]);
      if(Math.hypot(b[0]-q[0],b[1]-q[1])>1e-10) remaining.push([q,b]);
      return remaining;
    });
  }
  return pieces;
}

function collectSegments(lines, groups, bounds, xy, tolerance,exclusions) {
  const shared = new Set();
  if (tolerance>0) {
    const seen = new Set();
    for (const {path} of lines) for (const point of path) {
      const key = point.join(',');
      if (seen.has(key)) shared.add(key);
      else seen.add(key);
    }
  }
  for (const {path,group,...item} of lines) {
    const points = item.bridge || item.ramp || item.tunnel ? path : simplifyPath(path,tolerance,xy,bounds,shared);
    for (let i=1; i<points.length; i++) {
      const segment = clipSegment(points[i-1],points[i],bounds);
      if (!segment) continue;
      if(!exclusions.length) groups[group].push({segment,...item});
      else for(const part of outsideNativeTiles(segment,exclusions)) groups[group].push({segment:part,...item});
    }
  }
}

function collect(tile, {zoom,x,y}, bounds, groups, warnings, xy, options, tolerance, layers=STYLES, includePoints=true,exclusions=[]) {
  const clippedBounds = intersection(bounds,tileBounds(x,y,zoom));
  if (clippedBounds[0]>=clippedBounds[2] || clippedBounds[1]>=clippedBounds[3]) return;
  const tileMask = [rectRing(clippedBounds)];
  const mask=exclusions.length?polygonClipping.difference(tileMask,...exclusions.map(box=>[rectRing(box)])):tileMask;
  if(!mask.length) return;
  const lines = [];
  if (includePoints&&groups.detailPoints) collectDetailPoints(tile.layers.poi,{zoom,x,y},clippedBounds,groups.detailPoints,options);
  for (const [layer,group] of layers) {
    const source = tile.layers[layer];
    if (!source) continue;
    for (let i=0; i<source.length; i++) {
      const item = source.feature(i);
      const p = item.properties;
      const detailKind = group==='green' && options.proQuality && [p.subclass,p.class].find(kind=>LAND_DETAILS.has(kind));
      const isMinaret=group==='buildings'&&[p['tower:type'],p['building:part'],p.building,p.subclass,p.class].includes('minaret');
      const classname = isMinaret?'minaret':detailKind || p.class || '';
      if (group === 'green' && !(detailKind || LAND_CLASSES.has(classname) || LAND_CLASSES.has(p.subclass))) continue;
      if (group === 'buildings' && ['true','1'].includes(String(p.hide_3d))) continue;
      if (group === 'roads' && (!ROAD_CLASSES.has(classname)||Number(p.indoor)===1)) continue;
      if (group === 'waterways' && p.brunnel==='tunnel') continue;
      const geo = item.toGeoJSON(x,y,zoom).geometry;
      if (geo.type==='Polygon' || geo.type==='MultiPolygon') {
        if (group === 'roads' || group === 'waterways') continue;
        let polygons;
        try { polygons = polygonClipping.intersection(mask, geo.coordinates); }
        catch { warnings.add('Bazı harita öğelerinin sınır geometrisi geçersiz olduğu için atlandı.'); continue; }
        const height = Number(p.render_height) || (isMinaret?parseFloat(p.height)||24:6);
        const minHeight = Math.max(0,Number(p.render_min_height) || 0);
        const id = group==='buildings' && item.id ? `${item.id}:${height}:${minHeight}` : null;
        const structure=p.man_made==='bridge'||p.building==='bridge'||p.building==='bridge_support'||p.bridge==='yes'||classname==='bridge'
          ? 'bridge' : p.man_made==='bridge_pier'||classname==='bridge_pier'?'pier':undefined;
        for (const polygon of polygons) groups[group].push({polygon, class:classname, height, minHeight, id, structure});
      } else if (geo.type==='LineString' || geo.type==='MultiLineString') {
        if (group!=='roads' && group!=='waterways') continue;
        const paths = geo.type==='LineString' ? [geo.coordinates] : geo.coordinates;
        const bridge=p.brunnel==='bridge', tunnel=p.brunnel==='tunnel';
        const ford=p.brunnel==='ford', ramp=Number(p.ramp)===1 && classname!=='path';
        const width=Number(String(p.width??'').trim().match(/^(\d+(?:\.\d+)?)\s*m?$/)?.[1])||undefined;
        const lanes=Number.isInteger(Number(p.lanes))&&Number(p.lanes)>0?Number(p.lanes):undefined;
        const oneway=Math.abs(Number(p.oneway))===1?true:undefined;
        for (const path of paths) lines.push({path,group,class:classname,bridge,tunnel,ford,layer:Number(p.layer)||0,ramp,
          width,lanes,oneway,sourceId:item.id!==undefined?String(item.id):undefined});
      }
    }
  }
  collectSegments(lines,groups,clippedBounds,xy,tolerance,exclusions);
}

function mergeBuildings(buildings) {
  const buckets = new Map();
  const keep = [];
  for (const part of buildings) {
    if (!part.id) { keep.push(part); continue; }
    if (!buckets.has(part.id)) buckets.set(part.id, []);
    buckets.get(part.id).push(part);
  }
  for (const pieces of buckets.values()) {
    if (pieces.length===1) { keep.push(pieces[0]); continue; }
    try {
      for (const polygon of polygonClipping.union(...pieces.map(x=>x.polygon))) keep.push({...pieces[0],polygon});
    } catch { keep.push(...pieces); }
  }
  return keep;
}

// Building parts and their render heights are present in the z14 source tiles.
// Sample tile centres across huge selections without enumerating a world-sized grid.
export function buildingCoverage(bounds,limit=256) {
  const [w,s,e,n]=bounds;
  const [x0,y0]=tileXY(w,n,14).map(Math.floor),[x1,y1]=tileXY(e,s,14).map(Math.floor);
  const rows=y1-y0+1,cols=x1-x0+1,total=rows*cols;
  if(total<=limit) return {tiles:tilesFor(bounds,14),sampled:false};
  const nx=Math.max(1,Math.min(cols,limit,Math.floor(Math.sqrt(limit*cols/rows))));
  const ny=Math.min(rows,Math.floor(limit/nx));
  const tiles=[];
  for(let i=0;i<nx;i++) for(let j=0;j<ny;j++) {
    tiles.push({zoom:14,x:x0+Math.floor((i+.5)*cols/nx),y:y0+Math.floor((j+.5)*rows/ny)});
  }
  return {tiles,sampled:true};
}

export async function readFeatures(bounds, xy, warnings, options = {}, coverage,buildings) {
  const profile = RESOLUTIONS[options.resolution] ?? RESOLUTIONS.hd;
  const {zoom,tiles} = coverage ?? tileCoverage(bounds,14,profile.vectorTiles);
  const separate=zoom<14;
  buildings??=separate?buildingCoverage(bounds):{tiles,sampled:false};
  const cityLayers=[['building','buildings'],['transportation','roads']];
  const layers=separate?[...STYLES].filter(([layer])=>layer!=='building'&&layer!=='transportation'):STYLES;
  const template = await tileTemplate();
  const groups = { buildings:[], roads:[], water:[], waterways:[], green:[] };
  if (options.superDrawing || options.proQuality) groups.detailPoints = [];
  const detail=MAP_DETAILS[options.mapDetail]??MAP_DETAILS.normal;
  const baseTolerance=detail.lines>1?Math.max(.25,profile.lineTolerance):profile.lineTolerance;
  const tolerance = options.superDrawing ? 0 : baseTolerance*detail.lines;
  await inBatches(tiles,async tile => {
    const {x,y} = tile;
    collect(await vectorTile(template,zoom,x,y),tile,bounds,groups,warnings,xy,options,tolerance,layers);
  });
  if(separate) {
    if(buildings.sampled) {
      warnings.add(OVERVIEW_WARNING);
      const overview=tileCoverage(bounds,13,256);
      const nativeBoxes=buildings.tiles.map(t=>tileBounds(t.x,t.y,14));
      await inBatches(overview.tiles,async tile=>{
        const box=tileBounds(tile.x,tile.y,tile.zoom);
        const holes=nativeBoxes.filter(([w,s,e,n])=>w<box[2]&&e>box[0]&&s<box[3]&&n>box[1]);
        collect(await vectorTile(template,tile.zoom,tile.x,tile.y),tile,bounds,groups,warnings,xy,options,tolerance,cityLayers,false,holes);
      });
    }
    await inBatches(buildings.tiles,async tile=>{
      collect(await vectorTile(template,14,tile.x,tile.y),tile,bounds,groups,warnings,xy,options,tolerance,cityLayers,false);
    });
  }
  groups.buildings = mergeBuildings(groups.buildings);
  const position = point => xy(point).map(quantize);
  function unique(group, keyOf) {
    const seen = new Set();
    return group.filter(item=>{
      const key = keyOf(item);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  for (const key of ['buildings','water','green']) {
    groups[key] = groups[key].map(({polygon, class:kind,height,minHeight,structure,id})=>({
      rings:polygon.map(ring=>ring.map(position)), kind,
      ...(key==='buildings' ? {height:Math.max(.5,Math.min(1200,height)),minHeight,structure,sourceId:id??undefined} : {})
    }));
  }
  for (const key of ['roads','waterways']) {
    const segments = groups[key].map(({segment,class:kind,...properties})=>({segment:segment.map(position),kind,...properties}));
    groups[key] = unique(segments,item=>`${item.layer}:${item.bridge}:${item.tunnel}:${item.segment.map(p=>p.join(',')).sort().join('|')}`);
  }
  if (groups.detailPoints) {
    const points = groups.detailPoints.map(({kind,point})=>({kind,point:position(point)}));
    groups.detailPoints = unique(points,({kind,point})=>`${kind}:${point.join(',')}`);
  }
  const caps = {water:4500,green:8500,waterways:12500,detailPoints:profile.points};
  for(const [key,cap] of Object.entries(caps)) {
    if(!groups[key] || groups[key].length<=cap) continue;
    const size=groups[key].length;
    groups[key]=Array.from({length:cap},(_,i)=>groups[key][Math.floor(i*size/cap)]);
    warnings.add('Yoğun sahnede harita nesneleri örneklendi. Küçük seçimler daha fazla ayrıntı içerir.');
  }
  return groups;
}

export async function readTerrain(bounds, width, depth, warnings, profile = RESOLUTIONS.hd) {
  let {zoom,tiles} = tileCoverage(bounds,profile.terrainZoom,profile.terrainTiles);
  const sizes = Math.max(width,depth)>5500 ? profile.wideGrid : profile.grid;
  const [w,s,e,n] = bounds;
  function unavailable() {
    warnings.add('Yükseklik verisine ulaşılamadı. Zemin düz oluşturuldu.');
    return {columns:2,rows:2,values:[0,0,0,0],min:0,max:0,available:false,sourceZoom:null,tileCount:0};
  }
  let decoded;
  for (;;) {
    try {
      decoded = new Map(await inBatches(tiles,async ({x,y})=>[`${x}:${y}`,await demTile(zoom,x,y)]));
      break;
    } catch {
      if (zoom>12) {
        ({zoom,tiles} = tileCoverage(bounds,zoom-1,profile.terrainTiles));
        continue;
      }
      return unavailable();
    }
  }
  const values = [];
  for (let row=0; row<sizes; row++) {
    const lat = s + (n-s)*row/(sizes-1);
    for (let col=0; col<sizes; col++) {
      const [xx,yy] = tileXY(w+(e-w)*col/(sizes-1),lat,zoom);
      const x = Math.floor(xx), y = Math.floor(yy);
      const image = decoded.get(`${x}:${y}`);
      const px=(xx-x)*image.width-.5, py=(yy-y)*image.height-.5;
      const i=Math.floor(px), j=Math.floor(py), u=px-i, v=py-j;
      function sample(a,b) {
        const offX=Math.floor(a/image.width), offY=Math.floor(b/image.height);
        const next=decoded.get(`${x+offX}:${y+offY}`);
        const ix=next ? a-offX*image.width : Math.max(0,Math.min(a,image.width-1));
        const iy=next ? b-offY*image.height : Math.max(0,Math.min(b,image.height-1));
        const tile=next??image, idx=(iy*tile.width+ix)*4;
        const height=tile.data[idx]*256+tile.data[idx+1]+tile.data[idx+2]/256-32768;
        // Terrarium can contain missing values or outliers where source rasters meet.
        return tile.data[idx+3] && height>=-12000 && height<=9000 ? height : NaN;
      }
      const neighbors=[sample(i,j),sample(i+1,j),sample(i,j+1),sample(i+1,j+1)];
      const weights=[(1-u)*(1-v),u*(1-v),(1-u)*v,u*v];
      let total=0, used=0;
      for(let index=0;index<neighbors.length;index++) {
        if(!Number.isFinite(neighbors[index])) continue;
        total+=weights[index]*neighbors[index];
        used+=weights[index];
      }
      values.push(Math.round(total/used*10)/10);
    }
  }
  if(values.some(height=>!Number.isFinite(height))) {
    const coarse=zoom>0?await readTerrain(bounds,width,depth,new Set(),{...profile,terrainZoom:zoom-1}):null;
    if(coarse?.available) {
      for(let index=0;index<values.length;index++) {
        if(!Number.isFinite(values[index])) values[index]=coarse.values[index];
      }
    } else {
      const known=values.filter(Number.isFinite);
      if (!known.length) return unavailable();
      warnings.add('Eksik noktalardaki yükseklik, mevcut örneklerden tahmin edildi.');
      const estimate=known.reduce((sum,height)=>sum+height,0)/known.length;
      for(let index=0;index<values.length;index++) {
        if(!Number.isFinite(values[index])) values[index]=Math.round(estimate*10)/10;
      }
    }
  }
  return {columns:sizes,rows:sizes,values,min:Math.min(...values),max:Math.max(...values),available:true,
    sourceZoom:zoom,tileCount:tiles.length};
}

const loadScene = memoize(8, 900000, async (bounds, options) => {
  validateBounds(bounds,Infinity);
  const {width,depth,longitude,latitude,xy} = frame(bounds);
  const warnings = new Set();
  const profile = RESOLUTIONS[options.resolution];
  const detail=MAP_DETAILS[options.mapDetail];
  const scale=grid=>Math.min(225,1+Math.round((grid-1)*detail.grid));
  const terrainProfile={...profile,grid:scale(profile.grid),wideGrid:scale(profile.wideGrid)};
  const vector = tileCoverage(bounds,14,profile.vectorTiles);
  const buildings=vector.zoom===14?vector:buildingCoverage(bounds);
  const [features,terrain] = await Promise.all([
    readFeatures(bounds,xy,warnings,options,vector,buildings),readTerrain(bounds,width,depth,warnings,terrainProfile),
  ]);
  const resolution = {preset:options.resolution,vectorZoom:vector.zoom,vectorTiles:vector.tiles.length,
    buildingZoom:14,buildingTiles:buildings.tiles.length,buildingTilesSampled:Boolean(buildings.sampled),
    terrainZoom:terrain.sourceZoom,terrainTiles:terrain.tileCount,columns:terrain.columns,rows:terrain.rows};
  return {bounds,width,depth,area:areaKm2(bounds),origin:[longitude,latitude],features,terrain,resolution,
    mapDetail:options.mapDetail,warnings:[...warnings]};
}, result=>result.terrain.available && result.features.buildings.length<=50000 && result.features.roads.length<=80000);

export function scene(bounds, options = {}) {
  const resolution = Object.hasOwn(RESOLUTIONS,options?.resolution) ? options.resolution : 'hd';
  const mapDetail=Object.hasOwn(MAP_DETAILS,options?.mapDetail)?options.mapDetail:'normal';
  return loadScene(bounds,{resolution,mapDetail,superDrawing:options?.superDrawing===true,proQuality:options?.proQuality===true});
}
