import assert from 'node:assert/strict';
import test from 'node:test';
import {createProjectStore,projectMapSettings} from '../src/projects.js';

const bounds=[28.97,41.01,28.98,41.02];
const recipe={title:'Lamba',parts:[{shape:'cone',size:[.2,.2,.2],position:[0,0,0],rotation:[0,0,0],color:'#467844'}]};

function storage() {
  let value=null;
  return {getItem:()=>value,setItem:(_key,next)=>{value=next;}};
}

test('a map and model can be retrieved after creating a fresh store',()=>{
  const disk=storage(), store=createProjectStore(disk);
  const map=store.add({kind:'map',name:'İstanbul',bounds,settings:{quality:'xmax',resolution:'fuhd',mapDetail:'ultra',superDrawing:true,layers:{water:false}}});
  const prop=store.add({kind:'model',name:'Lamba',prompt:'Yeşil başlıklı lamba',recipe});
  const fresh=createProjectStore(disk);
  assert.deepEqual(fresh.list().map(item=>item.id),[prop.id,map.id]);
  assert.deepEqual(fresh.list().find(item=>item.id===map.id).bounds,bounds);
  assert.equal(fresh.list()[0].recipe.parts[0].shape,'cone');
  fresh.rename(map.id,'Boğaz');
  assert.equal(fresh.list()[0].name,'Boğaz');
  fresh.remove(prop.id);
  assert.equal(fresh.list().length,1);
});

test('backup import deduplicates and rejects a malformed backup without partial changes',()=>{
  const first=createProjectStore(storage());
  first.add({kind:'model',name:'Lamba',prompt:'Yeşil başlıklı lamba',recipe});
  const second=createProjectStore(storage());
  const backup=first.backup();
  assert.equal(second.restore(backup),1);
  assert.equal(second.restore(backup),0);
  const invalid=JSON.parse(backup);
  invalid.projects.push({...invalid.projects[0],id:'different',kind:'map',bounds:[2,1,1,2]});
  assert.throws(()=>second.restore(JSON.stringify(invalid)));
  assert.equal(second.list().length,1);
});

test('loading a saved map respects the current plan and restores layer preferences',()=>{
  const saved={quality:'xmax',resolution:'fuhd',mapDetail:'ultra',superDrawing:true,proQuality:true,layers:{water:false}};
  assert.deepEqual(projectMapSettings(saved,'standard'),{
    quality:'high',resolution:'hd',mapDetail:'normal',superDrawing:false,proQuality:false,
    layers:{terrain:true,buildings:true,roads:true,bridges:true,water:false,green:true},
  });
  const max=projectMapSettings(saved,'max');
  assert.equal(max.quality,'xmax');
  assert.equal(max.superDrawing,true);
  assert.equal(max.resolution,'fuhd');
});
