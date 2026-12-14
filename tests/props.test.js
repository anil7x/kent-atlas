import assert from 'node:assert/strict';
import test from 'node:test';
import {Box3,Color,Vector3} from 'three';
import {makeDescribedProp} from '../src/propModels.js';
import {applyFacadeFinish,validateModelRecipe} from '../src/modelRecipe.js';
import {parseRecipe} from '../server/propGeneration.js';

const base={shape:'box',size:[1,.2,.5],position:[2,-.2,3],rotation:[0,0,0],color:'#345678'};
const recipe={title:'Örnek',parts:[base]};

test('architectural recipes keep size, wall finish and storeys through reopening',()=>{
  for(const shape of ['house','apartment','office']) {
    const part={...base,shape,storeys:4,size:[16,13,10]};
    const saved=validateModelRecipe({...recipe,parts:[part]});
    assert.equal(saved.parts[0].storeys,4);
    const model=makeDescribedProp(JSON.parse(JSON.stringify(saved)));
    const bounds=new Box3().setFromObject(model,true);
    bounds.getSize(new Vector3()).toArray().forEach((value,i)=>assert.ok(Math.abs(value-part.size[i])<1e-5));
    assert.ok(Math.abs(bounds.min.y)<1e-5);
    const body=model.getObjectByName('Building shell');
    assert.equal(body.geometry.attributes.color.getX(0).toFixed(4),new Color(base.color).r.toFixed(4));
    assert.ok(model.getObjectByName('Windows, entrance and facade').geometry.attributes.position.count>1000);
    assert.ok(model.getObjectByName('Roof assembly').geometry.attributes.position.count>0);
  }
});

test('explicit apartment floor count survives a miniature or underspecified engine reply',()=>{
  const reply=JSON.stringify({title:'Apartman',dimensions:[0,1140,0],
    parts:[{...base,shape:'apartment',size:[60,190,60],anchor:[0,0,0]}]});
  const building=parseRecipe(reply,'6 katlı bir apartman').parts[0];
  assert.equal(building.storeys,6);
  assert.ok(building.size[1]>18&&building.size[0]>=7);
  assert.equal(parseRecipe(reply,'6 katlı, 190 cm yüksekliğinde bir maket').parts[0].size[1],1.9);
});

test('an explicit sand facade overrides an incorrect generated color only on the building',()=>{
  const recipe={title:'Kırmızı apartman',parts:[{...base,shape:'apartment',color:'#ff0000'},base]};
  const result=applyFacadeFinish(recipe,'Kum rengi cepheli 6 katlı bir apartman');
  assert.equal(result.parts[0].color,'#ccb891');
  assert.equal(result.parts[1],base);
});

test('object materials distinguish clear glass and brushed metal',()=>{
  const parts=['glass','metal'].map(finish=>({...base,finish}));
  const [glass,metal]=makeDescribedProp({...recipe,parts}).children;
  assert.ok(glass.material.transparent&&glass.material.opacity<.5);
  assert.ok(metal.material.metalness>.5);
});

test('a generated recipe preserves metre dimensions and sits on the ground',()=>{
  const model=makeDescribedProp(recipe),bounds=new Box3().setFromObject(model);
  const size=bounds.getSize(new Vector3());
  for(const [actual,expected] of [[size.x,1],[size.y,.2],[size.z,.5]]) assert.ok(Math.abs(actual-expected)<1e-5);
  assert.ok(Math.abs(bounds.min.y)<1e-6);
  assert.equal(model.userData.kind,'prompt');
  assert.equal(model.children[0].material.color.getHexString(),'345678');
});

test('explicit overall dimensions resize the completed geometry on the requested axes',()=>{
  const bounds=new Box3().setFromObject(makeDescribedProp({...recipe,dimensions:[0,.45,0]}),true);
  const size=bounds.getSize(new Vector3());
  assert.ok(Math.abs(size.y-.45)<1e-6);
  assert.ok(Math.abs(size.x-1)<1e-6);
  assert.ok(Math.abs(bounds.min.y)<1e-6);
});

test('the recipe rejects unsupported geometry and invalid dimensions',()=>{
  for(const part of [{...base,shape:'custom-code'},{...base,size:[1,2,Infinity]},{...base,color:'red'}]) {
    assert.throws(()=>validateModelRecipe({title:'Örnek',parts:[part]}));
  }
  assert.throws(()=>validateModelRecipe({title:'Örnek',parts:[]}));
});

test('base-anchored parts meet at their stated elevations after rotation',()=>{
  const model=makeDescribedProp({title:'Örnek',baseAnchored:true,parts:[
    {...base,label:'Taban',position:[0,0,0]},
    {...base,label:'Tekerlek',shape:'cylinder',size:[.5,.08,.5],position:[0,.2,0],rotation:[0,0,90]},
  ]});
  const [baseMesh,wheel]=model.children;
  assert.equal(wheel.name,'Tekerlek');
  assert.ok(Math.abs(new Box3().setFromObject(baseMesh,true).max.y-new Box3().setFromObject(wheel,true).min.y)<1e-6);
});

test('small vertical gaps close only where parts share a footprint',()=>{
  const model=makeDescribedProp({title:'Örnek',baseAnchored:true,parts:[
    {...base,size:[.2,.04,.2],position:[0,0,0]},
    {...base,size:[.03,.3,.03],position:[0,.04,0]},
    {...base,size:[.18,.1,.18],position:[0,.38,0]},
    {...base,size:[.18,.1,.18],position:[1,.38,0]},
  ]});
  const bounds=model.children.map(mesh=>new Box3().setFromObject(mesh,true));
  assert.ok(Math.abs(bounds[2].min.y-bounds[1].max.y)<1e-6);
  assert.ok(Math.abs(bounds[3].min.y-.38)<1e-6);
});
