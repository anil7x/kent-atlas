import assert from 'node:assert/strict';
import test from 'node:test';
import {VERSION} from '../src/version.js';
import { areaKm2, clipSegment, containsPoint, frame, LIMIT, linkedBounds, normalizeBounds, SAMPLE, tileBounds, tileXY, tilesFor, validateBounds } from '../src/geo.js';
import { heightField, makeModel } from '../src/model.js';
import {PLANS} from '../src/plans.js';
import {randomMapRecipe} from '../src/randomArea.js';

test('rectangle area is stable at the equator and smaller at high latitude',()=>{
  assert.ok(Math.abs(areaKm2([0,0,.01,.01])-1.2364)<.001);
  assert.ok(Math.abs(areaKm2([0,60,.01,60.01])/areaKm2([0,0,.01,.01])-.5)<.001);
  assert.ok(Math.abs(areaKm2(SAMPLE)-6.58)<.01);
  assert.deepEqual(normalizeBounds([18,42],[16,40]),[16,40,18,42]);
  assert.deepEqual(normalizeBounds([-190,-88],[187,90]),[-180,-LIMIT,180,LIMIT]);
  assert.throws(()=>validateBounds(['0',1,2,3]));
  assert.throws(()=>validateBounds([1,1,1,1]));
  assert.throws(()=>validateBounds([28,40,29,41]));
  assert.equal(validateBounds(SAMPLE),SAMPLE);
});

test('random regions use the selected km² and stay within plan limits',()=>{
  for(const kind of ['any','city','coast','mountain','forest']) {
    const recipe=randomMapRecipe(25,kind,25);
    assert.equal(recipe.area,25);
    assert.ok(Number.isInteger(recipe.seed));
    if(kind!=='any') assert.equal(recipe.kind,kind);
  }
  assert.equal(randomMapRecipe(.01,'any',25).area,.01);
  assert.throws(()=>randomMapRecipe(26,'city',25),/25 km²/);
});

test('tile bounds and coordinate convention agree',()=>{
  const t=tilesFor(SAMPLE,14)[0];
  const box=tileBounds(t.x,t.y,14);
  const center=frame(box);
  assert.deepEqual(tileXY(center.longitude,center.latitude,14).map(Math.floor),[t.x,t.y]);
  assert.deepEqual(frame(SAMPLE).xy([frame(SAMPLE).longitude,frame(SAMPLE).latitude]),[0,0]);
  assert.deepEqual(tileXY(-180,LIMIT,14).map(Math.floor),[0,0]);
});

test('line clipping and courtyard holes',()=>{
  assert.deepEqual(clipSegment([-1,1],[3,1],[0,0,2,2]),[[0,1],[2,1]]);
  assert.equal(clipSegment([-1,-1],[3,-1],[0,0,2,2]),null);
  assert.deepEqual(clipSegment([1,3],[1,-2],[0,0,2,2]),[[1,2],[1,0]]);
  const square = (a,b)=>[[a,a],[b,a],[b,b],[a,b],[a,a]];
  const rings=[square(0,10),square(3,7)];
  assert.equal(containsPoint([1,5],rings),true);
  assert.equal(containsPoint([5,5],rings),false);
});

test('elevation interpolation and model contain real sized meshes',()=>{
  const ring = [[-20,-20],[20,-20],[20,20],[-20,20],[-20,-20]];
  const data={width:100,depth:100,origin:[0,0],bounds:[-1,-1,1,1],
    terrain:{columns:2,rows:2,values:[10,20,30,40],min:10,max:40},
    features:{buildings:[{rings:[ring],height:12,minHeight:0}], water:[], green:[],waterways:[],
      roads:[{segment:[[-25,-25],[25,25]],kind:'minor'}]}};
  assert.equal(heightField(data)([0,0]),15);
  assert.equal(heightField(data)([50,50]),30);
  const {model,layers}=makeModel(data);
  assert.equal(model.children.length,6);
  assert.equal(layers.terrain.children[0].geometry.attributes.position.count,4);
  assert.ok(layers.buildings.children[0].geometry.attributes.position.count>=30);
  assert.ok(layers.roads.children[0].geometry.attributes.position.count>0);
});

test('deep ocean samples never stretch the terrain base or shift the sea datum',()=>{
  const ocean=[[-5000,-5000],[0,-5000],[0,5000],[-5000,5000],[-5000,-5000]];
  const data={width:10000,depth:10000,origin:[0,0],bounds:[-1,-1,1,1],
    terrain:{columns:4,rows:2,values:[-20759,-2000,-3,25,-20759,-2000,-3,25],min:-20759,max:25},
    features:{buildings:[],water:[{kind:'ocean',rings:[ocean]}],green:[],waterways:[],roads:[]}};
  for(const quality of ['veryLow','high','xmax']) {
    const {model,layers}=makeModel(data,quality,{resolution:'fuhd'});
    const base=layers.terrain.getObjectByName('Terrain base').geometry;
    base.computeBoundingBox();
    assert.equal(model.userData.elevationDatumOffsetMetres,-3);
    assert.ok(base.boundingBox.min.y>=-20);
    assert.ok(base.boundingBox.max.y<=28);
    const water=layers.water.children[0].geometry.getAttribute('position');
    assert.ok(Math.abs(water.getY(0)-3.35)<.001);
  }
});

test('isolated coastal elevation spikes outside water rings cannot stretch the high resolution scene base',()=>{
  const ocean=[[-100,-100],[0,-100],[0,100],[-100,100],[-100,-100]];
  const values=Array.from({length:81},(_,i)=>i%9<4?-1000:6+i%9);
  values[4*9+5]=-3125.6;
  const source={width:200,depth:200,origin:[0,0],bounds:[-1,-1,1,1],
    terrain:{columns:9,rows:9,values,min:-3125.6,max:14},
    features:{buildings:[],water:[{kind:'ocean',rings:[ocean]}],green:[],waterways:[],roads:[]}};
  const {model,layers}=makeModel(source,'high',{resolution:'fuhd'});
  const base=layers.terrain.getObjectByName('Terrain base').geometry;
  base.computeBoundingBox();
  assert.equal(model.userData.elevationDatumOffsetMetres,-.4);
  assert.ok(base.boundingBox.max.y-base.boundingBox.min.y<20);
  const elevations=layers.terrain.getObjectByName('Elevation grid').geometry.getAttribute('position');
  assert.ok(elevations.array.every(Number.isFinite));
  assert.equal(source.terrain.values[4*9+5],-3125.6);
});

test('a banked ninety-degree turn stays joined and above every terrain triangle',()=>{
  const data={width:80,depth:80,origin:[0,0],bounds:[-1,-1,1,1],
    terrain:{columns:2,rows:2,values:[0,0,0,40],min:0,max:40},
    features:{buildings:[],water:[],green:[],waterways:[],roads:[
      {segment:[[-40,0],[0,0]],kind:'primary'},{segment:[[0,0],[0,40]],kind:'primary'}
    ]}};
  const {layers}=makeModel(data);
  const pos=layers.roads.children[0].geometry.attributes.position;
  let outsideCorner=false;
  for (let i=0;i<pos.count;i+=3) {
    const points=Array.from({length:3},(_,j)=>[pos.getX(i+j),pos.getY(i+j),-pos.getZ(i+j)]);
    const [x,y,n]=[0,1,2].map(j=>(points[0][j]+points[1][j]+points[2][j])/3);
    const ground=Math.min((x+40)/80,(n+40)/80)*40;
    assert.ok(y>ground && y-ground<1, `road surface at ${[x,n]} sits ${y-ground} m from terrain`);
    outsideCorner ||= x>1 && n< -1;
    assert.ok(points.every(([px,,pn])=>Math.abs(px)<=40.0001 && Math.abs(pn)<=40.0001));
  }
  assert.ok(outsideCorner,'the outer corner has a continuous rounded surface');
});

test('the underlying building envelope remains flat in XMax',()=>{
  const outline=[[-9,-6],[9,-6],[9,6],[-9,6],[-9,-6]];
  const data={width:80,depth:80,origin:[0,0],bounds:[-1,-1,1,1],
    terrain:{columns:2,rows:2,values:[0,0,0,0],min:0,max:0},
    features:{buildings:[{rings:[outline],height:12,minHeight:0}],water:[],green:[],waterways:[],roads:[]}};
  const {layers,model}=makeModel(data,'xmax');
  const envelope=layers.buildings.children.find(mesh=>mesh.name==='Building footprints');
  assert.ok(!envelope.material.map);
  const positions=envelope.geometry.attributes.position;
  const levels=new Set(Array.from({length:positions.count},(_,i)=>positions.getY(i)));
  assert.equal(levels.size,2,'wall base and flat roof elevations');
  assert.equal(model.userData.release,VERSION);
});

test('a building wall remains grounded where terrain dips between footprint corners',()=>{
  const ring=[[-26,-14],[26,-14],[26,14],[-26,14],[-26,-14]];
  const data={width:80,depth:80,origin:[0,0],bounds:[-1,-1,1,1],
    terrain:{columns:3,rows:2,values:[15,0,15,15,0,15],min:0,max:15},
    features:{buildings:[{rings:[ring],height:12,minHeight:0}],water:[],green:[],waterways:[],roads:[]}};
  const {layers}=makeModel(data);
  const walls=layers.buildings.children.find(mesh=>mesh.name==='Building footprints').geometry.attributes.position;
  assert.ok(Array.from({length:walls.count},(_,i)=>walls.getY(i)).some(height=>height<0));
});

test('building and road details are emitted only in Max and XMax',()=>{
  const ring=[[-12,-9],[12,-9],[12,9],[-12,9],[-12,-9]];
  const data={width:80,depth:80,origin:[0,0],bounds:[-1,-1,1,1],
    terrain:{columns:5,rows:5,values:Array(25).fill(0),min:0,max:0},
    features:{buildings:[{rings:[ring],height:28,minHeight:0}],water:[],green:[],waterways:[],roads:[{segment:[[-39,20],[39,20]],kind:'primary'}]}};
  const keys=['low','high','max','xmax'],results=keys.map(quality=>makeModel(data,quality));
  assert.deepEqual(results.map(r=>r.model.userData.quality),keys);
  const counts=results.map(r=>r.layers.buildings.children.reduce((sum,m)=>sum+m.geometry.attributes.position.count,0));
  assert.ok(counts[0]===counts[1]&&counts[1]<counts[2]&&counts[2]<counts[3]);
  assert.deepEqual(results.map(r=>r.layers.roads.children.some(m=>m.name==='Road markings and curbs')),[false,false,true,true]);
});

test('plan area limits preserve geometry validation and support unrestricted selections',()=>{
  assert.deepEqual(Object.values(PLANS).map(p=>p.area),[25,35,45,100,255,Infinity]);
  const region=[0,0,.049,.049];
  assert.throws(()=>validateBounds(region,PLANS.standard.area),/25 km²/);
  assert.equal(validateBounds(region,PLANS.premium.area),region);
  assert.doesNotThrow(()=>validateBounds([-180,-80,180,80],PLANS.unlimited.area));
  assert.equal(tilesFor([-180,-80,180,80],14,73).length,73);
});

test('outdoor bridge deck triangles do not pass through a solid building or remove a clear raised crossing',()=>{
  const makeRing=(a,b)=>[[a,-5],[b,-5],[b,5],[a,5],[a,-5]];
  const data={width:80,depth:80,origin:[0,0],bounds:[-1,-1,1,1],
    terrain:{columns:3,rows:3,values:Array(9).fill(0),min:0,max:0},
    features:{buildings:[{rings:[makeRing(-10,0)],height:26,minHeight:0},{rings:[makeRing(9,16)],height:30,minHeight:12}],
      water:[],green:[],waterways:[],roads:[{segment:[[-35,0],[35,0]],kind:'primary',bridge:true}]}};
  const {layers}=makeModel(data,'xmax');
  const pos=layers.bridges.children.find(mesh=>mesh.name==='Bridge decks').geometry.attributes.position;
  let beneathRaised=false;
  for(let i=0;i<pos.count;i+=3) {
    const x=(pos.getX(i)+pos.getX(i+1)+pos.getX(i+2))/3;
    const z=(pos.getZ(i)+pos.getZ(i+1)+pos.getZ(i+2))/3;
    assert.ok(!(x> -9.99&&x<-.01&&Math.abs(z)<4.99),'solid building blocks the deck');
    beneathRaised ||= x>9&&x<16&&Math.abs(z)<4.9;
  }
  assert.ok(beneathRaised,'upper volume leaves room for the bridge below');
});

test('raised building volumes get piers only where a lower mapped structure cannot support them',()=>{
  const ring=[[-12,-9],[12,-9],[12,9],[-12,9],[-12,-9]];
  const data={width:80,depth:80,origin:[0,0],bounds:[-1,-1,1,1],
    terrain:{columns:2,rows:2,values:[0,0,0,0],min:0,max:0},
    features:{buildings:[{rings:[ring],height:14,minHeight:8},{rings:[ring],height:4,minHeight:0}],
      water:[],green:[],waterways:[],roads:[]}};
  assert.ok(makeModel(data).layers.buildings.children.some(mesh=>mesh.name==='Foundation piers'));
  data.features.buildings[1].height=8;
  assert.ok(!makeModel(data).layers.buildings.children.some(mesh=>mesh.name==='Foundation piers'));
});

test('mapped Bosphorus pylons and motorway are emitted as a connected bridge instead of window facades',()=>{
  const bounds=[29.025,41.039,29.041,41.053];
  const local=frame(bounds), a=local.xy([29.030271,41.049452]),b=local.xy([29.03821,41.041801]);
  const pylon=[[-4,-4],[4,-4],[4,4],[-4,4],[-4,-4]].map(([x,y])=>[a[0]+x,a[1]+y]);
  const data={...local,bounds,origin:[local.longitude,local.latitude],terrain:{columns:2,rows:2,values:[0,0,0,0],min:0,max:0},
    features:{buildings:[{rings:[pylon],height:165,minHeight:0}],water:[],green:[],waterways:[],roads:[{segment:[a,b],kind:'motorway',bridge:true}]}};
  const {layers}=makeModel(data,'xmax');
  assert.equal(layers.buildings.children.length,0);
  assert.equal(layers.roads.children.length,0);
  assert.ok(layers.bridges.children.some(o=>o.name==='Bridge towers and piers'));
  assert.ok(layers.bridges.children.some(o=>o.name==='Bridge cables and rails'));
  const deck=layers.bridges.children.find(o=>o.name==='Bridge decks').geometry.attributes.position;
  assert.ok(Array.from({length:deck.count},(_,i)=>deck.getY(i)).some(y=>y>64&&y<74));
  const profileCounts=['veryLow','low','high','max','xmax'].map(quality=>{
    const {model}=makeModel(data,quality);
    let total=0;
    model.traverse(o=>{if(o.isMesh) total+=o.geometry.attributes.position.count;});
    return total;
  });
  assert.ok(profileCounts[0]<profileCounts[1]&&profileCounts[2]<profileCounts[4]);
});

test('area links round-trip geographic precision and reject invalid rectangles',()=>{
  const box=[28.9688123456,41.0045123456,28.9976123456,41.0290123456];
  assert.deepEqual(linkedBounds(box.join(',')),box);
  assert.deepEqual(linkedBounds('28,40,29,41'),[28,40,29,41]);
  for (const value of [null,'','1,,2,3','1,0,999,10','-1,-90,1,90','0,0,.000001,.000001','3,4,1,5','1,2,NaN,4']) {
    assert.equal(linkedBounds(value),null);
  }
});
