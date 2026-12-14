import assert from 'node:assert/strict';
import test from 'node:test';
import {PNG} from 'pngjs';
import {readTerrain} from '../server/data.js';
import {terrainWithoutSpikes} from '../src/terrain.js';

test('consistent terrain relief, including land below sea level, is retained',()=>{
  const columns=9,rows=9;
  const values=Array.from({length:columns*rows},(_,i)=>-410+(i%columns)*42);
  const data={width:240,depth:240,terrain:{columns,rows,values,min:-410,max:-74}};
  assert.equal(terrainWithoutSpikes(data),data);
});

test('invalid Terrarium pixels do not skew valid neighbors and missing samples use coarser terrain',async t=>{
  const image=new PNG({width:2,height:2});
  const colors=[[128,12,0,255],[44,106,54,255],[128,12,0,255],[128,12,0,0]];
  image.data.set(colors.flat());
  const detailed=PNG.sync.write(image);
  image.data.set(Array.from({length:4},()=>[128,15,0,255]).flat());
  const coarse=PNG.sync.write(image);
  t.mock.method(globalThis,'fetch',async (url)=>new Response(url.includes('/15/')?detailed:coarse));
  const tiles={grid:9, wideGrid:9, terrainZoom:15, terrainTiles:4};
  const warnings=new Set();
  const terrain=await readTerrain([0,-.0108,.0108,-.0001],1200,1200,warnings,tiles);
  assert.equal(terrain.columns,9);
  assert.ok(terrain.values.includes(12));
  assert.ok(terrain.values.includes(15));
  assert.equal(terrain.min,12);
  assert.equal(terrain.max,15);
});

test('a temporary detailed tile error preserves terrain through lower zoom imagery',async t=>{
  const image=new PNG({width:2,height:2});
  image.data.set(Array.from({length:4},()=>[128,18,0,255]).flat());
  const pixels=PNG.sync.write(image);
  t.mock.method(globalThis,'fetch',async url=>url.includes('/15/')
    ? new Response(null,{status:503}) : new Response(pixels));
  const terrain=await readTerrain([1,1,1.005,1.005],600,600,new Set(),{
    grid:9,wideGrid:9,terrainZoom:15,terrainTiles:4,
  });
  assert.equal(terrain.available,true);
  assert.equal(terrain.sourceZoom,14);
  assert.equal(terrain.columns,9);
  assert.ok(terrain.values.every(height=>height===18));
});
