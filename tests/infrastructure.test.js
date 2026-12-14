import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import polygonClipping from 'polygon-clipping';
import {makeModel} from '../src/model.js';
import {auditInfrastructure} from '../src/infrastructureQA.js';
import {containsPoint} from '../src/geo.js';
import {difference,footprintMask} from '../src/footprints.js';

const loop=(x0,y0,x1,y1)=>[[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]];
const road=(a,b,properties={})=>({segment:[a,b],kind:'primary',...properties});
const data=features=>({width:100,depth:100,origin:[0,0],bounds:[-1,-1,1,1],
  terrain:{columns:3,rows:3,values:Array(9).fill(0),min:0,max:0},
  features:{buildings:[],roads:[],water:[],waterways:[],green:[],...features}});

function intersections(mesh,x,north) {
  if(!mesh) return [];
  mesh.updateMatrixWorld();
  const ray=new T.Raycaster(new T.Vector3(x,1000,-north),new T.Vector3(0,-1,0));
  return ray.intersectObject(mesh,false);
}

test('adjoining road strips share a single asphalt surface and a consistent divided width',()=>{
  const roads=[road([-45,0],[0,0],{oneway:true,width:7,lanes:2}),road([0,0],[45,0],{oneway:true,width:7,lanes:2}),
    road([.1,-40],[.1,0],{width:6}),road([-45,8],[45,8],{oneway:true,width:7,lanes:2})];
  const {layers}=makeModel(data({roads}),'xmax');
  const asphalt=layers.roads.getObjectByName('Road network');
  assert.equal(intersections(asphalt,.34,-1.13).length,1);
  assert.equal(intersections(asphalt,13.1,4).length,0);
});

test('shoreline excludes overlapping terrain triangles and surface road in unbridged water',()=>{
  const rings=[loop(1,-50,50,50)];
  const {layers}=makeModel(data({water:[{kind:'ocean',rings}],roads:[road([-45,1],[40,1],{width:7})]}));
  assert.equal(intersections(layers.terrain.getObjectByName('Elevation grid'),11.7,7.4).length,0);
  assert.equal(intersections(layers.roads.getObjectByName('Road network'),13.7,1.4).length,0);
  assert.equal(intersections(layers.water.getObjectByName('Water surfaces'),11.7,7.4).length,1);
});

test('fast footprint classification distinguishes a lake, its island, and the shoreline',()=>{
  const mask=footprintMask(10);
  const outer=loop(0,0,60,60), island=loop(20,20,40,40);
  mask.add([outer,island],'lake');
  assert.equal(mask.classify(loop(2,2,6,6)).coverage.length,1);
  assert.equal(mask.classify(loop(22,22,38,38)).coverage.length,0);
  assert.equal(mask.classify(loop(22,22,38,38)).crossings.length,0);
  assert.equal(mask.classify(loop(18,18,22,22)).crossings.length,1);
  assert.equal(mask.classify(loop(10,10,50,50)).crossings.length,1);
});

test('dense junction clipping preserves a shared surface and all obstruction gaps',()=>{
  const blocks=Array.from({length:6},(_,i)=>[loop(1+i*3,-1,2+i*3,5)]);
  const clipped=difference([loop(0,0,20,4)],blocks,()=>assert.fail('dense clipping failed'));
  assert.equal(clipped.length,7);
  for(let i=0;i<6;i++) assert.ok(!clipped.some(rings=>containsPoint([1.5+i*3,2],rings)));
  assert.ok(clipped.some(rings=>containsPoint([19.5,2],rings)));
});

test('integer clipping preserves islands and overlapping obstructions after a sweep failure',t=>{
  t.mock.method(polygonClipping,'difference',()=>{throw new Error('ambiguous edge ordering');});
  const masks=[[loop(2,2,14,14),loop(5,5,10,10)],[loop(12,2,16,14)]];
  const patches=difference([loop(0,0,20,20)],masks,()=>assert.fail('intersection lost'));
  const visible=(x,y)=>patches.some(rings=>containsPoint([x,y],rings));
  assert.ok(visible(1,1)&&visible(7,7));
  assert.ok(!visible(4,4)&&!visible(13,6)&&!visible(15,6));
});

test('buried road is represented separately, beneath terrain, with its source connectivity retained',()=>{
  const roads=[road([-45,0],[-25,0]),road([-25,0],[25,0],{tunnel:true,layer:-1}),road([25,0],[45,0])];
  const {model,layers}=makeModel(data({roads}));
  assert.equal(intersections(layers.roads.getObjectByName('Road network'),5,1).length,0);
  const bore=layers.roads.getObjectByName('Buried tunnel alignment');
  assert.ok(bore);
  bore.geometry.computeBoundingBox();
  assert.ok(bore.geometry.boundingBox.max.y<0);
  assert.equal(model.userData.infrastructure.nodes.find(node=>node.id==='topology').metrics.tunnels,1);
});

test('a supported tunnel portal opens a terrain slot and connects to the surface road',()=>{
  const tag={tunnel:true,layer:-1,width:8};
  const roads=[road([-145,0],[-90,0],{width:8}),road([-90,0],[-55,0],tag),road([-55,0],[55,0],tag),
    road([55,0],[90,0],tag),road([90,0],[145,0],{width:8})];
  const scene=data({roads});
  scene.width=300;
  const {layers,model}=makeModel(scene);
  const terrain=layers.terrain.getObjectByName('Elevation grid');
  const floor=layers.roads.getObjectByName('Buried tunnel alignment');
  assert.equal(intersections(terrain,-75,1).length,0);
  assert.equal(intersections(terrain,1,1).length,1);
  assert.ok(intersections(floor,-89,1)[0].point.y>.1);
  assert.ok(intersections(floor,1,1)[0].point.y< -4);
  assert.equal(model.userData.infrastructure.nodes.find(node=>node.id==='structures').metrics.portals,2);
});

test('an explicit bridge structure becomes a support model with clear carriageway',()=>{
  const rings=[loop(-3,-8,3,8)];
  const features={roads:[road([-45,0],[45,0],{bridge:true,layer:1,width:8})],
    buildings:[{rings,height:27,minHeight:0,structure:'bridge'}]};
  const {model,layers}=makeModel(data(features));
  assert.equal(layers.buildings.children.length,0);
  assert.ok(intersections(layers.bridges.getObjectByName('Bridge decks'),.71,1.41).length>0);
  assert.ok(layers.bridges.getObjectByName('Bridge towers and piers'));
  assert.equal(model.userData.infrastructure.nodes.find(node=>node.id==='structures').metrics.proxies,1);
});

test('a bridge crossing keeps a common carriageway above the lower road',()=>{
  const roads=[road([-45,0],[45,0],{bridge:true,layer:1,width:8}),road([0,-40],[0,40],{width:7})];
  const {layers,model}=makeModel(data({roads}),'xmax');
  const deck=layers.bridges.getObjectByName('Bridge decks');
  const below=intersections(layers.roads.getObjectByName('Road network'),.15,1.2)[0].point.y;
  const elevation=intersections(deck,.15,1.2).map(hit=>hit.point.y);
  assert.ok(Math.min(...elevation)-below>=4.7);
  assert.equal(model.userData.infrastructure.status,'passed');
  assert.equal(model.userData.infrastructure.nodes.find(node=>node.id==='export').status,'passed');
});

test('a confirmed solid that cannot be cleared produces a review record with coordinates',()=>{
  const roads=[road([-45,0],[45,0],{bridge:true,layer:1,width:8})];
  const buildings=[{rings:[loop(-6,-8,6,8)],height:60,minHeight:0}];
  const {model}=makeModel(data({roads,buildings}));
  const {issues,status}=model.userData.infrastructure;
  assert.equal(status,'review');
  assert.ok(issues.some(issue=>issue.code==='bridge-clearance-review'&&issue.points.length>0));
});

test('invalid geometry propagates from the critic to the export gate',()=>{
  const layer=new T.Group(), geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute([0,0,0,1,0,0,0,NaN,1],3));
  layer.add(new T.Mesh(geometry));
  const report=auditInfrastructure({source:data({}),layers:{roads:layer},
    plan:{roads:[],plans:[],qa:{}},roads:{},hydro:{},tunnels:{}});
  const stages=Object.fromEntries(report.nodes.map(node=>[node.id,node.status]));
  assert.equal(stages.roads,'passed');
  assert.equal(stages.geometry,'failed');
  assert.equal(stages.export,'failed');
  assert.equal(report.status,'failed');
});

test('road surface leaves occupied wall footprints intact',()=>{
  const rings=[loop(-5,0,13,15)];
  const {layers}=makeModel(data({roads:[road([-45,1],[40,1],{width:7})],buildings:[{rings,height:12,minHeight:0}]}));
  const asphalt=layers.roads.getObjectByName('Road network');
  assert.equal(intersections(asphalt,3.1,2.1).length,0);
  assert.ok(intersections(asphalt,-7.1,2.1).length);
});
