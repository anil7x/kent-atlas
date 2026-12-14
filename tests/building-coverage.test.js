import assert from 'node:assert/strict';
import test from 'node:test';
import Pbf from 'pbf';
import {buildingCoverage,readFeatures} from '../server/data.js';
import {frame,tileBounds} from '../src/geo.js';

function buildingTile(height,count=1,roadLength=200) {
  const tile=new Pbf();
  tile.writeMessage(3,(_,layer)=>{
    layer.writeVarintField(15,2);
    layer.writeStringField(1,'building');
    layer.writeVarintField(5,4096);
    layer.writeStringField(3,'render_height');
    layer.writeMessage(4,(_,value)=>value.writeVarintField(5,height));
    for(let i=0;i<count;i++) layer.writeMessage(2,(_,feature)=>{
      feature.writeVarintField(1,7+i);
      feature.writePackedVarint(2,[0,0]);
      feature.writeVarintField(3,3);
      const x=100+(i%160)*24,y=100+Math.floor(i/160)*24;
      feature.writePackedVarint(4,[9,2*x,2*y,26,16,0,0,16,15,0,15]);
    });
  });
  if(height===541||roadLength!==200) tile.writeMessage(3,(_,layer)=>{
    layer.writeVarintField(15,2);
    layer.writeStringField(1,'transportation');
    layer.writeVarintField(5,4096);
    layer.writeStringField(3,'class');
    layer.writeMessage(4,(_,value)=>value.writeStringField(1,'minor'));
    layer.writeMessage(2,(_,feature)=>{
      feature.writeVarintField(1,3);
      feature.writePackedVarint(2,[0,0]);
      feature.writeVarintField(3,2);
      feature.writePackedVarint(4,[9,200,200,10,2*roadLength,0]);
    });
  });
  return tile.finish();
}

test('coarser road coverage preserves the detailed building height and footprint',async t=>{
  const tile={zoom:14,x:8192,y:8192};
  const [w,s,e,n]=tileBounds(tile.x,tile.y,14);
  const bounds=[w+.00001,s+.00001,e-.00001,n-.00001],xy=frame(bounds).xy;
  t.mock.method(globalThis,'fetch',async url=>url.endsWith('/planet')
    ?Response.json({tiles:['https://tiles.example/{z}/{x}/{y}']}):new Response(buildingTile(url.includes('/14/')?541:6)));
  const layers=coverage=>readFeatures(bounds,xy,new Set(),{},coverage);
  const narrow=await layers({zoom:14,tiles:[tile]});
  const wide=await layers({zoom:13,tiles:[{zoom:13,x:4096,y:4096}]});
  assert.equal(narrow.buildings[0].height,541);
  assert.equal(narrow.roads[0].kind,'minor');
  assert.deepEqual(wide,narrow);
});

test('dense neighborhoods keep footprints past the former 24,000 feature limit',async t=>{
  const tile={zoom:14,x:8200,y:8200};
  const bounds=tileBounds(tile.x,tile.y,14);
  const count=24001,bytes=buildingTile(8,count);
  t.mock.method(globalThis,'fetch',async url=>url.endsWith('/planet')
    ?Response.json({tiles:['https://tiles.example/{z}/{x}/{y}']}):new Response(bytes));
  const {buildings}=await readFeatures(bounds,frame(bounds).xy,new Set(),{},{zoom:14,tiles:[tile]});
  assert.equal(new Set(buildings.map(part=>part.sourceId)).size,count);
});

test('unlimited selections bound building tile work and keep native zoom',()=>{
  const coverage=buildingCoverage([-170,-80,170,80]);
  assert.ok(coverage.sampled&&coverage.tiles.length>0&&coverage.tiles.length<=256);
  assert.ok(coverage.tiles.every(t=>t.zoom===14));
  assert.equal(new Set(coverage.tiles.map(t=>t.x+','+t.y)).size,coverage.tiles.length);
});

test('sampled regions fill the gaps from overview tiles without a second road below the native road',async t=>{
  const coarse={zoom:13,x:4107,y:4107},native={zoom:14,x:8214,y:8214};
  const [w,s,e,n]=tileBounds(coarse.x,coarse.y,13);
  const bounds=[w+.00001,s+.00001,e-.00001,n-.00001],xy=frame(bounds).xy;
  const edge=xy([tileBounds(native.x,native.y,14)[2],n])[0];
  t.mock.method(globalThis,'fetch',async url=>url.endsWith('/planet')
    ?Response.json({tiles:['https://tiles.example/{z}/{x}/{y}']})
    :new Response(url.includes('/14/')?buildingTile(541):buildingTile(6,160,3800)));
  const features=await readFeatures(bounds,xy,new Set(),{},{zoom:13,tiles:[coarse]},{tiles:[native],sampled:true});
  assert.equal(features.buildings.filter(b=>b.height===541).length,1);
  const overview=features.buildings.filter(b=>b.height===6);
  assert.ok(overview.length>50);
  assert.ok(overview.every(b=>b.rings[0].every(([x])=>x>=edge-.01)));
  assert.equal(features.roads.length,2);
  assert.ok(features.roads.some(r=>Math.abs(r.segment[0][0]-edge)<.01 && r.segment[1][0]>edge+1));
});
