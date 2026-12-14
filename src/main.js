import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { createIcons, Layers, Map as MapIcon, Box, Download, ArrowRight, ArrowUpRight, Trash2, Hand,
  SquareDashed, Scan, MapPin, ChevronRight, Globe2, Plus, Minus, Focus, ArrowDownToLine,
  Mountain, Building2, Route, Waves, Trees, Camera, Cable, LockKeyhole, KeyRound, ScanLine, Shuffle, Check, X, Link2, Copy } from 'lucide';
import { areaKm2, normalizeBounds, rectRing, linkedBounds, SAMPLE, BRIDGE_SAMPLE, MINARET_SAMPLE, validateBounds, OVERVIEW_WARNING } from './geo.js';
import { createGeneratedScene,randomMapRecipe,validateGeneratedMap } from './randomArea.js';
import { VERSION } from './version.js';
import { QUALITY } from './quality.js';
import { PLANS,RESOLUTIONS,MAP_DETAILS,DETAIL_PLAN,allowsPlan,qualityPlan,OWNER_MESSAGE } from './plans.js';
import { projectMapSettings } from './projects.js';
import { saveProject } from './projectLibrary.js';
import { formatNumber,t,translatedError } from './localization.js';
import { onPreferencesChanged,preferences } from './preferences.js';

const $=id=>document.getElementById(id);
document.querySelector('meta[name="application-version"]').content=VERSION;
$('app-version').textContent=VERSION;
const icons={Layers,Map:MapIcon,Box,Download,ArrowRight,ArrowUpRight,Trash2,Hand,SquareDashed,Scan,
  MapPin,ChevronRight,Globe2,Plus,Minus,Focus,ArrowDownToLine,Mountain,Building2,Route,Waves,Trees,Camera,Cable,LockKeyhole,KeyRound,ScanLine,Shuffle,Check,X,Link2,Copy};
createIcons({icons});
const world = {center:[12,19],zoom:1.08};
const map = new maplibregl.Map({container:'map',style:'https://tiles.openfreemap.org/styles/positron',...world,
  minZoom:.4,maxZoom:19,renderWorldCopies:false,
  dragRotate:false,boxZoom:false,pitchWithRotate:false,attributionControl:{compact:false}});
map.touchZoomRotate.disableRotation();

let bounds, generatedMap, selectionError='', pendingCorner, drag, mode='pan', display='map', sceneData, sceneKey, viewer;
const hasSelection=()=>Boolean(bounds||generatedMap);
let selectionSourceReady=false, loadRequest, sceneBuilt=false, rendering=false;
let workspaceVisible=!document.querySelector('body > main').hidden;
let quality='high', resolution='hd', mapDetail='normal', plan='standard', ownerToken='', ownerTimeout;
const extras={'super-drawing':false,'pro-quality':false};
const labelLayers=new Map();
const moveTime=duration=>preferences.motion?duration:0;
const preference=key=>{try {return localStorage.getItem(`kent-atlasi-${key}`);} catch {return null;}};
function remember(key,value) {
  try {localStorage.setItem(`kent-atlasi-${key}`,value);} catch { /* Storage is optional. */ }
}
const savedQuality=preference('quality');
if(Object.hasOwn(QUALITY,savedQuality)&&allowsPlan(plan,qualityPlan(savedQuality))) quality=savedQuality;
const savedResolution=preference('resolution');
if(Object.hasOwn(RESOLUTIONS,savedResolution)&&allowsPlan(plan,RESOLUTIONS[savedResolution].minPlan)) resolution=savedResolution;
const savedDetail=preference('map-detail');
if(Object.hasOwn(MAP_DETAILS,savedDetail)&&allowsPlan(plan,MAP_DETAILS[savedDetail].minPlan)) mapDetail=savedDetail;
function planMessage(required) {
  const minimum=t('{name} planı gerekir.',{name:t(PLANS[required].name)});
  return ownerToken?minimum:`${minimum} ${t(OWNER_MESSAGE)}`;
}
const sliders={
  'map-detail':{choices:MAP_DETAILS,current:()=>mapDetail,locked:key=>!allowsPlan(plan,MAP_DETAILS[key].minPlan),
    message:key=>planMessage(MAP_DETAILS[key].minPlan),set:key=>{mapDetail=key;}},
  quality:{choices:QUALITY,current:()=>quality,locked:key=>!allowsPlan(plan,qualityPlan(key)),
    message:key=>planMessage(qualityPlan(key)),set:key=>{quality=key;}},
  resolution:{choices:RESOLUTIONS,current:()=>resolution,locked:key=>!allowsPlan(plan,RESOLUTIONS[key].minPlan),
    message:key=>planMessage(RESOLUTIONS[key].minPlan),set:key=>{resolution=key;}},
};
function updateRange(name,key) {
  const slider=sliders[name], range=$(`${name}-range`);
  const label=t(slider.choices[key].label);
  const isLocked=slider.locked(key);
  range.style.setProperty('--value',`${100*range.value/range.max}%`);
  range.setAttribute('aria-valuetext',isLocked?`${label} · ${t('Kilitli')}`:label);
  $(`${name}-value`).textContent=label;
  range.classList.toggle('locked',isLocked);
}
function syncDetails() {
  for(const [name,slider] of Object.entries(sliders)) {
    const key=slider.current();
    $(`${name}-range`).value=Object.keys(slider.choices).indexOf(key);
    updateRange(name,key);
    for(const button of $(`${name}-choices`).children) {
      const choice=button.dataset.detailChoice, locked=slider.locked(choice);
      button.classList.toggle('locked',locked);
      button.setAttribute('aria-pressed',String(choice===key));
      const label=t(slider.choices[choice].label);
      button.querySelector('span').textContent=label;
      button.setAttribute('aria-label',locked?`${label} · ${t('Kilitli')}`:label);
      button.title=locked?slider.message(choice):'';
    }
  }
  for(const [id,active] of Object.entries(extras)) {
    const button=$(id), locked=!allowsPlan(plan,DETAIL_PLAN);
    button.classList.toggle('locked',locked);
    button.setAttribute('aria-pressed',String(active));
    button.setAttribute('aria-label',`${button.querySelector('strong').textContent}${locked?` · ${t('Ultra planında açılır')}`:''}`);
    button.title=locked?planMessage(DETAIL_PLAN):'';
  }
}
function refreshScene() {
  if($('random-dialog').open) return;
  if(loadRequest||(sceneBuilt&&display==='scene')) generate();
  else if(sceneBuilt&&hasSelection()) paint(bounds,true,generatedMap);
}
for(const [name,slider] of Object.entries(sliders)) {
  const range=$(`${name}-range`), keys=Object.keys(slider.choices);
  function change(key) {
    if(slider.locked(key)) {syncDetails();openPlans(slider.message(key));return;}
    if(key===slider.current()) return;
    slider.set(key);
    remember(name,key);
    syncDetails();
    refreshScene();
  }
  range.oninput=()=>updateRange(name,keys[range.value]);
  range.onchange=()=>change(keys[range.value]);
  const buttons=keys.map((key,index)=>{
    const button=document.createElement('button');
    button.type='button';
    button.dataset.detailChoice=key;
    button.dataset.detailSlider=name;
    button.style.setProperty('--stop',`${100*index/(keys.length-1)}%`);
    const label=document.createElement('span'), icon=document.createElement('i');
    label.textContent=slider.choices[key].label;
    icon.className='detail-lock';
    icon.dataset.lucide='lock-keyhole';
    icon.setAttribute('aria-hidden','true');
    button.append(label,icon);
    button.onclick=()=>change(key);
    return button;
  });
  $(`${name}-choices`).replaceChildren(...buttons);
}
for(const id of Object.keys(extras)) $(id).onclick=()=>{
  if(!allowsPlan(plan,DETAIL_PLAN)) {openPlans(planMessage(DETAIL_PLAN));return;}
  extras[id]=!extras[id];
  syncDetails();
  refreshScene();
};
syncDetails();
const areaLabel=area=>Number.isFinite(area)?`${formatNumber(area)} km²`:t('Alan sınırı yok');
function setPlan(key) {
  const changed=key!==plan;
  plan=key;
  if(!allowsPlan(plan,qualityPlan(quality))) {
    quality=Object.keys(QUALITY).filter(level=>allowsPlan(plan,qualityPlan(level))).at(-1);
    remember('quality',quality);
  }
  if(!allowsPlan(plan,RESOLUTIONS[resolution].minPlan)) {
    resolution=Object.keys(RESOLUTIONS).filter(level=>allowsPlan(plan,RESOLUTIONS[level].minPlan)).at(-1);
    remember('resolution',resolution);
  }
  if(!allowsPlan(plan,MAP_DETAILS[mapDetail].minPlan)) {
    mapDetail=Object.keys(MAP_DETAILS).filter(level=>allowsPlan(plan,MAP_DETAILS[level].minPlan)).at(-1);
    remember('map-detail',mapDetail);
  }
  if(!allowsPlan(plan,DETAIL_PLAN)) for(const id of Object.keys(extras)) extras[id]=false;
  drawPlans();
  syncDetails();
  if($('random-dialog').open) updateRandomLimit();
  if(changed&&hasSelection()) paint(bounds,true,generatedMap);
}
function drawPlans() {
  $('active-plan').textContent=`${t(PLANS[plan].name)} · ${areaLabel(PLANS[plan].area)}`;
  $('plan-options').replaceChildren(...Object.entries(PLANS).map(([key,item])=>{
    const button=document.createElement('button'), locked=key!=='standard'&&!ownerToken;
    const selected=plan===key;
    button.type='button'; button.className='plan-item'+(locked?' locked':'');
    button.setAttribute('aria-pressed',String(selected));
    button.setAttribute('aria-label',`${t(item.name)} ${areaLabel(item.area)}${locked?` · ${t('Kilitli')}`:''}`);
    const name=document.createElement('span'), area=document.createElement('span'), limit=document.createElement('span');
    const badge=document.createElement('span'), icon=document.createElement('i');
    name.className='plan-name'; name.textContent=t(item.name);
    area.className='plan-area'; area.textContent=areaLabel(item.area);
    const maximum=Object.values(RESOLUTIONS).filter(item=>allowsPlan(key,item.minPlan)).at(-1);
    limit.className='plan-resolution'; limit.textContent=maximum.label;
    badge.className='plan-badge'; badge.setAttribute('aria-hidden','true');
    icon.dataset.lucide=locked?'lock-keyhole':selected?'check':'chevron-right';
    badge.append(icon);
    button.append(name,badge,area,limit);
    button.onclick=()=>{
      if(locked) {$('plan-status').textContent=t(OWNER_MESSAGE);return;}
      const rebuild=!$('random-dialog').open&&key!==plan&&hasSelection()&&(loadRequest||(sceneBuilt&&display==='scene'));
      setPlan(key);
      $('plans-dialog').close();
      if(rebuild) generate();
    };
    return button;
  }));
  $('owner-entry').hidden=Boolean(ownerToken);
  createIcons({icons});
}
function openPlans(message='') {
  $('plan-status').textContent=message;
  drawPlans();
  if(!$('plans-dialog').open) $('plans-dialog').showModal();
}
$('plans').onclick=()=>openPlans();
function showOwnerForm(show) {
  $('owner-form').hidden=!show;
  $('owner-entry').setAttribute('aria-expanded',String(show));
  if(show) $('owner-code').focus();
  else $('owner-form').reset();
}
$('owner-entry').onclick=()=>showOwnerForm($('owner-form').hidden);
$('plans-dialog').addEventListener('close',()=>showOwnerForm(false));
function lockOwner() {
  clearTimeout(ownerTimeout);
  ownerToken='';
  setPlan('standard');
  $('plan-status').textContent='';
}
window.addEventListener('pageshow',event=>{
  if(event.persisted&&ownerToken) lockOwner();
});
$('owner-form').onsubmit=async event=>{
  event.preventDefault();
  const submit=$('owner-form').querySelector('button');
  submit.disabled=true;
  try {
    const result=await request('/api/access',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({code:$('owner-code').value})});
    if(!result.token) throw new Error('Sahip oturumu başlatılamadı.');
    ownerToken=result.token;
    ownerTimeout=setTimeout(()=>{
      lockOwner();
      $('plan-status').textContent=t('Sahip oturumu sona erdi.');
    },Math.max(0,result.expiresAt-Date.now()));
    showOwnerForm(false);
    syncDetails();
    drawPlans();
    $('plan-status').textContent=t('Sahip erişimi açıldı. Bir alan planı seçebilirsin.');
  } catch(error) {
    $('plan-status').textContent=translatedError(error.message);
    if(!$('owner-form').hidden) $('owner-code').select();
  } finally {submit.disabled=false;}
};
const layerState={terrain:true,buildings:true,roads:true,bridges:true,water:true,green:true};
const layerControls={};
const layoutLayers=[['terrain','mountain','Arazi'],['buildings','building-2','Binalar'],['roads','route','Yollar'],
  ['bridges','cable','Köprüler'],['water','waves','Su alanları'],['green','trees','Ağaçlar ve yeşil alanlar']];
for(const [key,icon,name] of layoutLayers) {
  const label=document.createElement('label');
  label.className='layer-row';
  label.innerHTML=`<input type="checkbox" checked><i data-lucide="${icon}"></i><span></span>`;
  label.lastChild.textContent=t(name);
  layerControls[key]=label.firstChild;
  label.firstChild.onchange=e=>{layerState[key]=e.target.checked;viewer?.layer(key,layerState[key]);};
  $('layers').append(label);
}
createIcons({icons});
const dataFor = box => ({type:'FeatureCollection',features:box ? [{type:'Feature',properties:{},
  geometry:{type:'Polygon',coordinates:[rectRing(box)]}}]:[]});
map.on('load',()=>{
  for (const [layer,color] of Object.entries({water:'#c4dde1',park:'#dce8d5',landcover_wood:'#d0e0cb'})) {
    if (map.getLayer(layer)) map.setPaintProperty(layer,'fill-color',color);
  }
  map.addSource('selection',{type:'geojson',data:dataFor(bounds)});
  map.addLayer({id:'selection-fill',type:'fill',source:'selection',paint:{'fill-color':'#2b7763','fill-opacity':.22}});
  map.addLayer({id:'selection-line',type:'line',source:'selection',paint:{'line-color':'#246856','line-width':2.6}});
  selectionSourceReady=true;
  for(const layer of map.getStyle().layers) {
    if(layer.type==='symbol'&&layer.layout?.['text-field']) labelLayers.set(layer.id,layer.layout.visibility??'visible');
  }
  syncMapLabels();
  $('map').dataset.ready='true';
  const params=new URLSearchParams(location.search);
  if(params.has('alan')) {
    const box=linkedBounds(params.get('alan'));
    if(!box) {
      status('Alan bağlantısı geçersiz.','error');
      return;
    }
    paint(box,true);
    focusSelection(box);
    return;
  }
  const example=params.get('ornek');
  if(example==='bogaz'||example==='sultanahmet') {
    quality='high';
    syncDetails();
    showExample(example==='bogaz'?BRIDGE_SAMPLE:MINARET_SAMPLE);
  }
});

function syncMapLabels() {
  for(const [id,visibility] of labelLayers) map.setLayoutProperty(id,'visibility',preferences.labels?visibility:'none');
  $('map').dataset.labels=preferences.labels?'on':'off';
}

$('zoom-in').onclick=()=>map.zoomIn({duration:moveTime(300)});
$('zoom-out').onclick=()=>map.zoomOut({duration:moveTime(300)});
$('reset-map').onclick=()=>map.flyTo({...world,duration:moveTime(600)});

function focusSelection(box) {
  const [west,south,east,north]=box;
  map.resize();
  map.fitBounds([[west,south],[east,north]],{padding:56,duration:0,maxZoom:17});
}
$('focus-selection').onclick=()=>focusSelection(bounds);
const areaLink=$('area-link');
const areaLinkField=$('area-link-field');
$('share-selection').onclick=()=>{
  if(!bounds||selectionError) return;
  const url=new URL(location.pathname,location.origin);
  url.searchParams.set('alan',bounds.join(','));
  areaLinkField.value=url.href;
  $('area-link-status').textContent='';
  areaLink.showModal();
  areaLinkField.focus();
  areaLinkField.select();
};
$('copy-area-link').onclick=async()=>{
  try {
    await navigator.clipboard.writeText(areaLinkField.value);
    $('area-link-status').textContent=t('Alan bağlantısı kopyalandı.');
  } catch {
    areaLinkField.focus();
    areaLinkField.select();
    $('area-link-status').textContent=t('Bağlantıyı seçili kutudan kopyala.');
  }
};

let currentStatus='';
function status(message='', type='') {
  const output=$('preview-status');
  currentStatus=message;
  output.hidden=!message;
  output.textContent=translatedError(message);
  output.dataset.type=type;
}

function show(which) {
  if (which==='scene'&&!sceneBuilt) return;
  display=which;
  for (const key of ['map','scene']) {
    $(key+'-panel').hidden=key!==which;
    const button=$('tab-'+key);
    button.classList.toggle('active',key===which);
    button.setAttribute('aria-pressed',String(key===which));
  }
  viewer?.visible(workspaceVisible&&which==='scene');
  if (which==='map') {
    $('layer-menu').open=false;
    scheduleMapSize();
  }
}
$('tab-map').onclick=()=>show('map');
$('tab-scene').onclick=()=>show('scene');
$('home-camera').onclick=()=>viewer?.focus();
$('top-camera').onclick=()=>viewer?.focus(true);
function scheduleMapSize() { requestAnimationFrame(()=>map.resize()); }

export function setWorkspaceVisible(visible) {
  workspaceVisible=visible;
  viewer?.visible(visible&&display==='scene');
  if(visible&&display==='map') scheduleMapSize();
}

function setMode(next) {
  if(mode==='draw'&&next!=='draw') paint(bounds,false,generatedMap);
  mode=next;
  pendingCorner=drag=undefined;
  const drawing=next==='draw';
  if (drawing) { show('map'); map.dragPan.disable(); }
  else map.dragPan.enable();
  map.getCanvas().style.cursor=drawing?'crosshair':'';
  map.getCanvas().classList.toggle('drawing',drawing);
  $('pan').classList.toggle('active',!drawing); $('draw').classList.toggle('active',drawing);
  $('pan').setAttribute('aria-pressed',String(!drawing)); $('draw').setAttribute('aria-pressed',String(drawing));
}
$('pan').onclick=()=>setMode('pan');
$('draw').onclick=()=>setMode(mode==='draw'?'pan':'draw');

function paint(box, committed=false, generated) {
  if (selectionSourceReady) map.getSource('selection').setData(dataFor(box));
  const area=generated?.area??(box?areaKm2(box):null);
  $('area').textContent=area===null?'—':formatNumber(area,area<.1?4:2);
  if (!committed) return;
  const url=new URL(location.href);
  if(url.searchParams.has('alan') && linkedBounds(url.searchParams.get('alan'))?.join(',')!==box?.join(',')) {
    url.searchParams.delete('alan');
    history.replaceState(history.state,'',url);
  }
  bounds=box;
  generatedMap=generated;
  cancelLoad();
  sceneData=undefined;
  selectionError='';
  try {
    if(generated) validateGeneratedMap(generated,PLANS[plan].area);
    else if(box) validateBounds(box,PLANS[plan].area);
  } catch(error) {
    selectionError=error.message;
  }
  status(selectionError,selectionError?'error':'');
  $('focus-selection').disabled=!bounds;
  $('share-selection').disabled=!bounds||Boolean(selectionError);
  $('clear').disabled=!hasSelection();
  $('save-map-project').disabled=!hasSelection();
  $('generate').disabled=!hasSelection()||Boolean(selectionError);
  $('generate').classList.remove('busy');
  $('generate').querySelector('span').textContent=t('3B sahne oluştur');
  if (sceneBuilt) {
    sceneBuilt=false;
    viewer?.clear();
    $('tab-scene').disabled=$('export').disabled=true;
    $('render-panel').hidden=true;
    show('map');
  }
}
$('clear').onclick=()=>{setMode('pan'); paint(undefined,true);};
$('save-map-project').onclick=()=>{
  if(!hasSelection()) return;
  const area=generatedMap?.area??areaKm2(bounds);
  const name=`${t(generatedMap?'Kurmaca harita':'Harita')} · ${formatNumber(area,4)} km²`;
  const location=generatedMap?{generatedMap}:{bounds:[...bounds]};
  saveProject({kind:'map',name,...location,settings:{quality,resolution,mapDetail,
    superDrawing:extras['super-drawing'],proQuality:extras['pro-quality'],layers:{...layerState}}},
  ()=>status('Alan projelere kaydedildi.'));
};

export function restoreMapProject(project) {
  const settings=projectMapSettings(project.settings,plan);
  ({quality,resolution,mapDetail}=settings);
  extras['super-drawing']=settings.superDrawing;
  extras['pro-quality']=settings.proQuality;
  for(const [key,visible] of Object.entries(settings.layers)) {
    layerState[key]=visible;
    layerControls[key].checked=visible;
  }
  syncDetails();
  if(project.generatedMap) {
    showGeneratedMap(project.generatedMap);
    return;
  }
  show('map');
  setMode('pan');
  focusSelection(project.bounds);
  paint(project.bounds,true);
  if(selectionError) return;
  const limited=['quality','resolution','mapDetail','superDrawing','proQuality'].some(key=>project.settings[key]!==settings[key]);
  status(limited?'Proje açıldı. Kilitli ayarlar etkin plana göre uyarlandı.':'Alan geri yüklendi.','');
}

const canvas=map.getCanvas();
function pointAt(event) {
  const box=canvas.getBoundingClientRect();
  const x=Math.max(0,Math.min(box.width,event.clientX-box.left));
  const y=Math.max(0,Math.min(box.height,event.clientY-box.top));
  const point=map.unproject([x,y]);
  return [point.lng,point.lat];
}
canvas.addEventListener('pointerdown',event=>{
  if (mode!=='draw'||event.button!==0||!event.isPrimary) return;
  event.preventDefault();
  canvas.setPointerCapture(event.pointerId);
  drag={start:pointAt(event),x:event.clientX,y:event.clientY,moved:false};
});
canvas.addEventListener('pointermove',event=>{
  if (mode!=='draw'||(!drag&&!pendingCorner)) return;
  if (drag) drag.moved ||= Math.hypot(event.clientX-drag.x,event.clientY-drag.y)>6;
  const from=pendingCorner || (drag?.moved ? drag.start : null);
  if (from) paint(normalizeBounds(from,pointAt(event)));
});
canvas.addEventListener('pointerup',event=>{
  if (!drag||mode!=='draw') return;
  if (drag.moved||pendingCorner) {
    paint(normalizeBounds(pendingCorner||drag.start,pointAt(event)),true);
    setMode('pan');
  } else {
    pendingCorner=drag.start;
  }
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  drag=undefined;
});
canvas.addEventListener('pointercancel',()=>{setMode('pan'); paint(bounds,false,generatedMap);});
document.addEventListener('keydown',event=>{
  if (event.key!=='Escape'||document.querySelector('dialog[open]')) return;
  if ($('layer-menu').open) {
    $('layer-menu').open=false;
    $('layer-menu').querySelector('summary').focus();
    return;
  }
  cancelLoad();setMode('pan');paint(bounds,false,generatedMap);
});

async function request(url,options) {
  const res=await fetch(url,options);
  const result=await res.json();
  if (!res.ok) throw new Error(result.error||'İstek tamamlanamadı.');
  return result;
}

let currentStage=0;
function loading(stage) {
  currentStage=stage;
  $('loading').hidden=false;
  $('loading-stage').textContent=t('Aşama {step} / 3',{step:stage+1});
  for(const [index,step] of [...$('loading-steps').children].entries()) {
    step.classList.toggle('done',index<stage);
    if(index===stage) step.setAttribute('aria-current','step'); else step.removeAttribute('aria-current');
  }
}

function finishLoad() {
  $('loading').hidden=true;
  $('generate').disabled=!hasSelection()||Boolean(selectionError);
  $('generate').classList.remove('busy');
  $('generate').querySelector('span').textContent=t('3B sahne oluştur');
  $('export').disabled=!sceneBuilt;
  $('render').disabled=!sceneBuilt||rendering;
}
function cancelLoad() {
  if(!loadRequest) return;
  loadRequest.abort();
  loadRequest=null;
  finishLoad();
  status();
}
$('cancel-load').onclick=cancelLoad;
const painted=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));

async function generate() {
  if (!hasSelection()||selectionError) return;
  loadRequest?.abort();
  const controller=new AbortController();
  loadRequest=controller;
  const recipe=generatedMap;
  const level=quality;
  const settings={resolution,mapDetail,superDrawing:extras['super-drawing'],proQuality:extras['pro-quality']};
  const params=new URLSearchParams({bounds:bounds?.join(',')??'',plan,resolution,mapDetail,
    superDrawing:String(Number(settings.superDrawing)),proQuality:String(Number(settings.proQuality))});
  if(qualityPlan(level)!=='standard') params.set('quality',level);
  const key=recipe?`${JSON.stringify(recipe)}:${params}`:params.toString();
  const cached=sceneKey===key?sceneData:null;
  $('generate').disabled=true;
  $('export').disabled=true;
  $('render').disabled=true;
  $('generate').classList.add('busy');
  $('generate').querySelector('span').textContent=t('Sahne oluşturuluyor…');
  status();
  loading(cached?1:0);
  try {
    const [result,viewerModule]=await Promise.all([
      cached??(recipe?painted().then(()=>controller.signal.aborted?null:createGeneratedScene(recipe,settings)):
        request(`/api/scene?${params}`,{signal:controller.signal,
          headers:ownerToken?{Authorization:`Bearer ${ownerToken}`}:undefined})),
      viewer?null:import('./viewer.js'),
    ]);
    if (controller.signal.aborted) return;
    loading(1);
    await painted();
    if (controller.signal.aborted) return;
    if(!viewer) viewer=viewerModule.createViewer($('model-viewport'));
    viewer.load(result,level,settings);
    sceneData=result;
    sceneKey=key;
    for (const [key,value] of Object.entries(layerState)) viewer.layer(key,value);
    sceneBuilt=true;
    $('tab-scene').disabled=false;
    $('render-panel').hidden=false;
    $('map-source').hidden=Boolean(recipe);
    $('generated-source').hidden=!recipe;
    show('scene');
    viewer.focus();
    loading(2);
    await painted();
    if (controller.signal.aborted) return;
    const warnings=result.warnings.filter(warning=>warning!==OVERVIEW_WARNING);
    status(warnings.map(warning=>t(warning)).join(' '),warnings.length?'warning':'');
  } catch(error) {
    if(!controller.signal.aborted) status(error.message,'error');
  } finally {
    if(loadRequest===controller) {
      loadRequest=null;
      finishLoad();
    }
  }
}
$('generate').onclick=generate;
function showExample(box) {
  setMode('pan'); show('map');
  map.fitBounds([[box[0],box[1]],[box[2],box[3]]],{padding:70,duration:moveTime(700),maxZoom:14});
  paint(box,true);
  generate();
}
$('example').onclick=()=>showExample(SAMPLE);
function showGeneratedMap(recipe) {
  setMode('pan');
  paint(undefined,true,recipe);
  return generate();
}

const randomDialog=$('random-dialog');
const settingsPanel=document.querySelector('.detail-panel');
const settingsAnchor=settingsPanel.nextElementSibling;
function updateRandomLimit() {
  const field=$('random-area'), limit=PLANS[plan].area;
  if(Number.isFinite(limit)) field.max=limit;
  else field.removeAttribute('max');
  $('random-limit').textContent=`${t(PLANS[plan].name)} · ${areaLabel(limit)}`;
  $('random-error').hidden=true;
}
$('random-map').onclick=()=>{
  updateRandomLimit();
  $('random-settings').append(settingsPanel);
  randomDialog.showModal();
  $('random-area').focus();
};
randomDialog.addEventListener('close',()=>{
  if(!randomDialog.open) settingsAnchor.before(settingsPanel);
});
$('random-form').onsubmit=event=>{
  event.preventDefault();
  try {
    const recipe=randomMapRecipe($('random-area').valueAsNumber,$('random-kind').value,PLANS[plan].area);
    randomDialog.close();
    showGeneratedMap(recipe);
  } catch(error) {
    $('random-error').textContent=translatedError(error.message);
    $('random-error').hidden=false;
  }
};
$('export').onclick=async()=>{
  if(!sceneData||!sceneBuilt) return;
  $('export').disabled=true;
  try { await viewer.download(); }
  catch(error) {status(`${t('GLB oluşturulamadı.')} ${translatedError(error.message)}`,'error');}
  finally { $('export').disabled=!sceneBuilt; }
};
$('render').onclick=async()=>{
  if(!sceneBuilt||loadRequest||rendering) return;
  rendering=true;
  $('render').disabled=true;
  const label=$('render').querySelector('span');
  label.textContent=t('PNG hazırlanıyor…');
  try {
    show('scene');
    await painted();
    if(loadRequest||!sceneBuilt) return;
    await viewer.renderImage();
  } catch(error) {status(`${t('PNG oluşturulamadı.')} ${translatedError(error.message)}`,'error');}
  finally {label.textContent=t('PNG render al');rendering=false;$('render').disabled=!sceneBuilt||Boolean(loadRequest);}
};
drawPlans();
onPreferencesChanged((next,previous)=>{
  if(next.labels!==previous.labels) syncMapLabels();
  if(next.language===previous.language) return;
  drawPlans();
  syncDetails();
  for(const [key,,name] of layoutLayers) layerControls[key].parentElement.lastChild.textContent=t(name);
  paint(bounds,false,generatedMap);
  $('preview-status').textContent=translatedError(currentStatus);
  $('generate').querySelector('span').textContent=t(loadRequest?'Sahne oluşturuluyor…':'3B sahne oluştur');
  if(loadRequest) loading(currentStage);
  if(rendering) $('render').querySelector('span').textContent=t('PNG hazırlanıyor…');
});
setMode('pan');
