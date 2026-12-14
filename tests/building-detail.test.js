import assert from 'node:assert/strict';
import test from 'node:test';
import {Box3,Raycaster,Vector3} from 'three';
import {makeModel} from '../src/model.js';

const footprint=(west,south,east,north)=>[[west,south],[east,south],[east,north],[west,north],[west,south]];
const data=(buildings,roads=[])=>({width:100,depth:100,origin:[0,0],bounds:[-1,-1,1,1],
  terrain:{columns:3,rows:3,values:Array(9).fill(0),min:0,max:0},
  features:{buildings,roads,water:[],waterways:[],green:[]}});

function triangles(layer) {
  let count=0;
  layer.traverse(({geometry})=>{
    if(geometry) count+=(geometry.index?.count??geometry.getAttribute('position').count)/3;
  });
  return count;
}

const streetBuilding={rings:[footprint(-12,12,12,28)],height:15,minHeight:0};

test('the Sultanahmet dome keeps its eaves and narrows to a single crown',()=>{
  const ring=Array.from({length:16},(_,i)=>[10*Math.cos(i*Math.PI/8),10*Math.sin(i*Math.PI/8)]);
  const source={sourceId:'4005620882:62:52',rings:[[...ring,ring[0]]],height:62,minHeight:52};
  const {layers}=makeModel(data([source]));
  const mesh=layers.buildings.getObjectByName('Lead dome roofs');
  assert.ok(mesh);
  const positions=mesh.geometry.attributes.position;
  const top=new Box3().setFromObject(mesh,true).max.y;
  assert.ok(Math.abs(top-62)<.04);
  for(let i=0;i<positions.count;i++) {
    if(positions.getY(i)>top-.001) assert.ok(Math.hypot(positions.getX(i),positions.getZ(i))<.05);
  }
});

test('only a mapped minaret receives the tapered shaft and a single tip at its stated height',()=>{
  const tower={rings:[footprint(-3,-3,3,3)],height:45,minHeight:0};
  const other={...tower,rings:[footprint(11,11,17,17)]};
  const {layers}=makeModel(data([{...tower,kind:'minaret',galleries:2},other]),'high',{mapDetail:'max'});
  const mesh=layers.buildings.getObjectByName('Minarets');
  const bounds=new Box3().setFromObject(mesh,true);
  assert.ok(Math.abs(bounds.max.y-45)<.04);
  assert.ok(bounds.min.x>=-3&&bounds.max.x<=3);
  const positions=mesh.geometry.attributes.position;
  for(let i=0;i<positions.count;i++) {
    if(positions.getY(i)>bounds.max.y-.001) assert.ok(Math.hypot(positions.getX(i),positions.getZ(i))<1e-5);
  }
  assert.ok(layers.buildings.getObjectByName('Building footprints'));
});

test('a large Max facade uses fully tiled windows when the geometry budget is sparse',()=>{
  const tower={rings:[footprint(-24,-21,24,21)],height:110,minHeight:0};
  const {layers}=makeModel(data([tower]),'high',{mapDetail:'max'});
  const tiled=layers.buildings.children.find(m=>m.name.startsWith('City window facades'));
  assert.ok(tiled);
  const uv=tiled.geometry.attributes.uv;
  assert.ok(Array.from({length:uv.count},(_,i)=>uv.getY(i)).some(n=>n>=33));
});

test('Max masonry is metre-mapped and balconies project past one metre on a clear frontage',()=>{
  const {layers}=makeModel(data([streetBuilding]),'high',{mapDetail:'max'});
  const face=layers.buildings.getObjectByName('Masonry courses');
  const uv=face.geometry.attributes.uv,pos=face.geometry.attributes.position;
  assert.equal(uv.count,pos.count);
  assert.equal(face.material.map.image.width,256);
  for(let i=0;i<pos.count;i+=6) {
    const width=Math.hypot(pos.getX(i+1)-pos.getX(i),pos.getZ(i+1)-pos.getZ(i));
    assert.ok(Math.abs(width-(uv.getX(i+1)-uv.getX(i))*1.28)<1e-4);
  }
  const facade=layers.buildings.getObjectByName('Building facade and roof detail');
  const balcony=new Raycaster(new Vector3(-7.5,4,-10.97),new Vector3(0,-1,0),0,1.2);
  assert.ok(balcony.intersectObject(facade).length);
});

test('a Max apartment entrance has a projecting canopy and the roof has pitched glazing',()=>{
  const {layers}=makeModel(data([streetBuilding]),'high',{mapDetail:'max'});
  const facade=layers.buildings.getObjectByName('Building facade and roof detail');
  const roof=layers.buildings.getObjectByName('Rooftop parapets and equipment');
  const canopy=new Raycaster(new Vector3(0,3,-11.3),new Vector3(0,-1,0),0,1);
  assert.ok(canopy.intersectObject(facade).length);
  const normals=roof.geometry.getAttribute('normal');
  assert.ok(Array.from({length:normals.count},(_,i)=>normals.getY(i)).some(n=>Math.abs(n)>.7&&Math.abs(n)<.97));
});

test('Normal map detail at High scene quality keeps a simple building shell',()=>{
  const {layers}=makeModel(data([streetBuilding]),'high',{mapDetail:'normal'});
  assert.equal(triangles(layers.buildings),10);
});

test('Max map detail adds facade and roof geometry at High scene quality',()=>{
  const {layers,buildingCount}=makeModel(data([streetBuilding]),'high',{mapDetail:'max'});
  assert.equal(buildingCount,1);
  assert.ok(triangles(layers.buildings)>=100,'the building shell should gain visible facade and roof geometry');

  const bounds=new Box3().setFromObject(layers.buildings,true);
  assert.ok(bounds.max.x>12.05);
  assert.ok(bounds.max.y>15.25);
  assert.ok(Math.abs(bounds.min.y+.24)<1e-5,'the shell should keep its original ground contact');
});

test('Max building detail preserves the clearance below an elevated building over a bridge',()=>{
  const building={rings:[footprint(-12,-8,12,8)],height:32,minHeight:18};
  const bridge={segment:[[-45,0],[45,0]],kind:'primary',bridge:true,layer:1,width:8};
  const {model,layers}=makeModel(data([building],[bridge]),'high',{mapDetail:'max'});
  const laneZ=-4/3;
  const ray=new Raycaster(new Vector3(.37,50,laneZ),new Vector3(0,-1,0));
  model.updateMatrixWorld();
  const deck=ray.intersectObject(layers.bridges.getObjectByName('Bridge decks'));
  const buildingHits=ray.intersectObject(layers.buildings);
  assert.ok(deck.length>0);
  assert.ok(buildingHits.length>0);
  const roadway=deck[0].point.y;
  assert.ok(buildingHits.every(hit=>hit.point.y>roadway+4.7));

  const lane=new Raycaster(new Vector3(-20,roadway+1,laneZ),new Vector3(1,0,0),0,40);
  assert.equal(lane.intersectObject(layers.buildings).length,0);
  assert.equal(model.userData.infrastructure.status,'passed');
});
