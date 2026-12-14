import assert from 'node:assert/strict';
import test from 'node:test';
import {createGeneratedScene,randomMapRecipe,validateGeneratedMap} from '../src/randomArea.js';
import {containsPoint} from '../src/geo.js';
import {makeModel} from '../src/model.js';
import {createProjectStore} from '../src/projects.js';

const coast={area:5,kind:'coast',seed:12913};

test('new urban maps build a dense harbor with a waterfront skyline and two connected banks',()=>{
  for(const kind of ['city','coast']) for(const seed of [13,117,950]) {
    const recipe={...randomMapRecipe(5,kind,25),seed};
    assert.equal(recipe.layout,'harbor');
    const scene=createGeneratedScene(recipe), f=scene.features;
    const wet=p=>f.water.some(w=>containsPoint(p,w.rings));
    let waterSamples=0;
    for(let i=0;i<30;i++) for(let j=0;j<30;j++) {
      waterSamples+=Number(wet([scene.width*((i+.5)/30-.5),scene.depth*((j+.5)/30-.5)]));
    }
    assert.ok(waterSamples>150&&waterSamples<490);
    assert.ok(f.buildings.length>1000);
    assert.ok(f.buildings.filter(b=>b.height>100).length>=8);
    assert.ok(f.buildings.some(b=>b.height>180&&b.rings[0][0][1]<0));
    assert.ok(f.buildings.every(b=>b.rings[0].every(p=>!wet(p))));
    assert.ok(f.roads.filter(r=>r.bridge).length>=2);
    assert.deepEqual(validateGeneratedMap(recipe),recipe);
  }
});

test('a seed recreates a fictional region of the requested size',()=>{
  const scene=createGeneratedScene(coast);
  assert.deepEqual(scene,createGeneratedScene(coast));
  assert.notDeepEqual(scene.features,createGeneratedScene({...coast,seed:996}).features);
  assert.equal(scene.width*scene.depth,coast.area*1e6);
  assert.throws(()=>validateGeneratedMap({...coast,area:26},25),/25 km²/);
});

test('terrain profiles produce distinct habitats with buildings outside the water',()=>{
  const scenes=Object.fromEntries(['city','coast','mountain','forest'].map(kind=>[kind,createGeneratedScene({...coast,kind})]));
  assert.ok(scenes.city.features.buildings.length>scenes.forest.features.buildings.length*2);
  assert.ok(scenes.mountain.terrain.max>scenes.city.terrain.max+70);
  assert.ok(scenes.city.features.roads.some(road=>road.bridge));
  assert.ok(scenes.coast.features.water.length);
  assert.ok(scenes.forest.features.green.some(feature=>feature.kind==='forest'));
  for(const scene of Object.values(scenes)) for(const {rings} of scene.features.buildings) {
    assert.ok(rings[0].every(point=>!scene.features.water.some(water=>containsPoint(point,water.rings))));
  }
});

test('generated terrain and bridge pass mesh checks and persist in a project backup',()=>{
  const scene=createGeneratedScene({...coast,kind:'city',area:.8},{resolution:'sd'});
  const {model,buildingCount,bridges}=makeModel(scene,'high');
  assert.ok(bridges>0&&buildingCount>0);
  assert.notEqual(model.userData.infrastructure.status,'failed');
  assert.equal(model.userData.generatedMap.seed,coast.seed);
  assert.ok(!model.userData.sourceLinks);

  const storage=()=>{
    let value;
    return {getItem:()=>value,setItem:(_,next)=>{value=next;}};
  };
  const first=createProjectStore(storage()), second=createProjectStore(storage());
  first.add({kind:'map',generatedMap:coast,name:'Kurmaca harita',settings:{resolution:'sd'}});
  assert.equal(second.restore(first.backup()),1);
  assert.deepEqual(second.list()[0].generatedMap,coast);
});
