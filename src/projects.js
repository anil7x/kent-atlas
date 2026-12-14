import {validateBounds} from './geo.js';
import {validateModelRecipe} from './modelRecipe.js';
import {allowsPlan,DETAIL_PLAN,MAP_DETAILS,qualityPlan,RESOLUTIONS} from './plans.js';
import {QUALITY} from './quality.js';
import {validateGeneratedMap} from './randomArea.js';

const key='kent-atlasi-projects';
const format='kent-atlasi-projects-v1';
const limit=120;
export const PROJECT_FILE_LIMIT=1024*1024;
const layers=['terrain','buildings','roads','bridges','water','green'];

function mapSettings(value) {
  return {
    quality:Object.hasOwn(QUALITY,value?.quality)?value.quality:'high',
    resolution:Object.hasOwn(RESOLUTIONS,value?.resolution)?value.resolution:'hd',
    mapDetail:Object.hasOwn(MAP_DETAILS,value?.mapDetail)?value.mapDetail:'normal',
    superDrawing:value?.superDrawing===true,
    proQuality:value?.proQuality===true,
    layers:Object.fromEntries(layers.map(layer=>[layer,value?.layers?.[layer]!==false])),
  };
}

export function projectMapSettings(value,plan) {
  const settings=mapSettings(value);
  return {
    ...settings,
    quality:allowsPlan(plan,qualityPlan(settings.quality))?settings.quality:'high',
    resolution:allowsPlan(plan,RESOLUTIONS[settings.resolution].minPlan)?settings.resolution:'hd',
    mapDetail:allowsPlan(plan,MAP_DETAILS[settings.mapDetail].minPlan)?settings.mapDetail:'normal',
    superDrawing:allowsPlan(plan,DETAIL_PLAN)&&settings.superDrawing,
    proQuality:allowsPlan(plan,DETAIL_PLAN)&&settings.proQuality,
  };
}

function validName(value) {
  if(typeof value!=='string'||!value.trim()||value.trim().length>80) throw new Error('Proje adı 1–80 karakter olmalı.');
  return value.trim();
}

function validateProject(value) {
  if(!value||typeof value.id!=='string'||!/^[a-zA-Z0-9-]{1,80}$/.test(value.id)||
    !Number.isSafeInteger(value.updated)||value.updated<0||value.updated>8640000000000000) {
    throw new Error('Proje kaydı geçersiz.');
  }
  const {id,kind,updated}=value, base={id,kind,updated,name:validName(value.name)};
  if(kind==='map'&&value.generatedMap!==undefined) {
    return {...base,generatedMap:validateGeneratedMap(value.generatedMap),settings:mapSettings(value.settings)};
  }
  if(kind==='map') return {...base,bounds:[...validateBounds(value.bounds,Infinity)],settings:mapSettings(value.settings)};
  if(kind==='model'&&typeof value.prompt==='string'&&value.prompt.length<=600) {
    return {...base,prompt:value.prompt,recipe:validateModelRecipe(value.recipe)};
  }
  throw new Error('Proje türü veya içeriği geçersiz.');
}

export function createProjectStore(storage) {
  function list() {
    const saved=storage.getItem(key);
    return saved?unpack(saved):[];
  }
  function write(projects) {
    if(projects.length>limit) throw new Error(`En fazla ${limit} proje kaydedebilirsin.`);
    const raw=JSON.stringify({format,projects});
    if(new TextEncoder().encode(raw).byteLength>PROJECT_FILE_LIMIT) throw new Error('Proje arşivi dolu.');
    try {storage.setItem(key,raw);} catch {throw new Error('Projeler bu tarayıcıda kaydedilemedi.');}
  }
  function unpack(raw) {
    const data=JSON.parse(raw);
    if(data?.format!==format||!Array.isArray(data.projects)||data.projects.length>limit) throw new Error('Kent Atlası proje dosyası geçersiz.');
    return data.projects.map(validateProject);
  }
  return {
    list,
    add(value) {
      const project=validateProject({...value,id:crypto.randomUUID(),updated:Date.now()});
      write([project,...list()]);
      return project;
    },
    rename(id,name) {
      const projects=list();
      const project=projects.find(item=>item.id===id);
      if(!project) throw new Error('Proje bulunamadı.');
      const renamed={...project,name:validName(name),updated:Date.now()};
      write([renamed,...projects.filter(item=>item.id!==id)]);
    },
    remove(id) {write(list().filter(item=>item.id!==id));},
    backup() {return JSON.stringify({format,projects:list()});},
    restore(raw) {
      if(new TextEncoder().encode(raw).byteLength>PROJECT_FILE_LIMIT) throw new Error('Proje dosyası çok büyük.');
      const projects=list(), known=new Set(projects.map(item=>item.id));
      const incoming=[];
      for(const project of unpack(raw)) {
        if(known.has(project.id)) continue;
        known.add(project.id);
        incoming.push(project);
      }
      if(incoming.length) write([...incoming,...projects].sort((a,b)=>b.updated-a.updated));
      return incoming.length;
    },
  };
}
