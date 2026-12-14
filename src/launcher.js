import './style.css';
import './themes.css';
import {ArrowRight,BookmarkPlus,Box,Camera,createIcons,Download,FolderOpen,History,Layers,Map as MapIcon,Moon,Settings2,Sun,Upload,X} from 'lucide';
import changelog from './releaseHistory.tr.md?raw';
import {VERSION} from './version.js';
import {applyFacadeFinish} from './modelRecipe.js';
import {connectProjectLibrary,downloadFile,saveProject} from './projectLibrary.js';
import {mountAtlasIllustration} from './atlasIllustration.js';
import {mountLauncherDots} from './launcherDots.js';
import {localizeDocument,t,translatedError} from './localization.js';
import {preferences} from './preferences.js';
import {mountSettings} from './settings.js';
import {archivedRelease} from './releaseNotes.js';

const $=id=>document.getElementById(id);
$('launcher-version').textContent=VERSION;
document.querySelector('meta[name="application-version"]').content=VERSION;
const icons={ArrowRight,BookmarkPlus,Box,Camera,Download,FolderOpen,History,Layers,Map:MapIcon,Moon,Settings2,Sun,Upload,X};
localizeDocument();
mountSettings();
for(const id of ['launcher','settings-dialog','versions-dialog','model-dialog','projects-dialog','project-edit-dialog','.workspace-actions']) {
  createIcons({icons,root:id.startsWith('.')?document.querySelector(id):$(id)});
}
mountAtlasIllustration($('launcher-city'));
mountLauncherDots($('launcher'),$('launcher-dots'));

const launcher=$('launcher'), trigger=$('start');
const workspace=document.querySelectorAll('body > .topbar, body > main');
let mapWorkspace;

function showLauncher() {
  for(const panel of workspace) panel.hidden=true;
  launcher.hidden=false;
  mapWorkspace?.setWorkspaceVisible(false);
}

async function start(project) {
  if(trigger.disabled) return;
  trigger.disabled=true;
  launcher.inert=true;
  $('launcher-error').hidden=true;
  try {
    mapWorkspace??=await import('./main.js');
    for(const panel of workspace) panel.hidden=false;
    launcher.hidden=true;
    mapWorkspace.setWorkspaceVisible(true);
    if(project) mapWorkspace.restoreMapProject(project);
    const url=new URL(location.href);
    if(url.searchParams.has('menu')) {
      url.searchParams.delete('menu');
      history.replaceState(history.state,'',url);
    }
    document.querySelector('.top-tabs .tab.active')?.focus();
  } catch(error) {
    showLauncher();
    $('launcher-error').textContent=translatedError(error.message);
    $('launcher-error').hidden=false;
    if(project) throw error;
  } finally {trigger.disabled=false;launcher.inert=false;}
}
trigger.onclick=()=>start();
$('return-home').onclick=event=>{
  if(event.button||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey) return;
  event.preventDefault();
  history.replaceState(history.state,'',event.currentTarget.href);
  showLauncher();
  if(!trigger.disabled) trigger.focus();
};
const entry=new URLSearchParams(location.search);
if(!entry.has('menu')) {
  const example=entry.get('ornek');
  if(entry.has('alan')) start();
  else if(example==='korfez') start({generatedMap:{area:5,kind:'city',layout:'harbor',seed:117},settings:{
    quality:'high',resolution:'hd',mapDetail:'normal',
  }});
  else if(preferences.startup==='map'||['bogaz','sultanahmet'].includes(example)) start();
}

function renderVersions() {
  const list=$('versions-list');
  list.replaceChildren();
  for(const [,version,description] of changelog.matchAll(/^- \*\*(v\d+\.\d+)\*\* — (.+)$/gm)) {
    const item=document.createElement('li'), label=document.createElement('strong'), note=document.createElement('span');
    label.textContent=version;
    const detail=description.replace(/\s*\[[^\]]+\]\([^)]+\)/g,'');
    note.textContent=archivedRelease(version,preferences.language)??t(detail);
    if(note.textContent===detail) note.lang='tr';
    item.append(label,note);
    list.append(item);
  }
}
$('open-versions').onclick=()=>{renderVersions();$('versions-dialog').showModal();};

let propViewer, models, propRequest, currentModel, downloading=false;
const propDialog=$('model-dialog'), form=$('prop-form'), exportButton=$('prop-export');
const generateButton=form.querySelector('button[type=submit]');
const input=$('prop-prompt'), saveButton=$('prop-save'), pngButton=$('prop-png');
function syncModelActions() {
  const working=Boolean(propRequest)||downloading;
  const ready=currentModel?.prompt===input.value.trim();
  input.readOnly=working;
  generateButton.disabled=!propViewer||working;
  saveButton.disabled=exportButton.disabled=pngButton.disabled=working||!ready;
}
function status(message='') {
  $('prop-status').textContent=t(message);
  $('prop-status').hidden=!message;
}
async function openModel(project) {
  if(!propDialog.open) propDialog.showModal();
  status('3B önizleme hazırlanıyor…');
  syncModelActions();
  try {
    if(!propViewer) {
      const [library,{createPropViewer}]=await Promise.all([import('./propModels.js'),import('./propViewer.js')]);
      if(!propDialog.open) return;
      models=library;
      propViewer=createPropViewer($('prop-viewport'));
    }
    if(project) {
      propRequest?.abort();
      input.value=project.prompt;
      showProp(project.recipe,project.prompt);
    }
    status();
  } catch(error) {status(translatedError(error.message));}
  finally {syncModelActions();}
}
function showProp(recipe,prompt) {
  const model=models.makeDescribedProp(recipe);
  propViewer.show(model);
  currentModel={recipe,prompt};
  $('prop-name').textContent=model.name;
  $('prop-name').hidden=false;
}
$('open-model').onclick=()=>openModel();
connectProjectLibrary({map:start,model:openModel});
propDialog.addEventListener('close',()=>{if(!propDialog.open) propRequest?.abort();});
form.oninput=syncModelActions;
form.onsubmit=async event=>{
  event.preventDefault();
  if(!propViewer||propRequest||downloading) return;
  const prompt=input.value.trim();
  if(prompt.length<3) {status('En az 3 karakterlik bir açıklama yaz.');return;}
  const request=new AbortController();
  propRequest=request;
  syncModelActions();
  status('Model hazırlanıyor…');
  try {
    const response=await fetch('/api/prop',{method:'POST',signal:request.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt})});
    const recipe=await response.json();
    if(!response.ok) throw new Error(recipe.error||'Model oluşturulamadı.');
    if(request.signal.aborted) return;
    showProp(applyFacadeFinish(recipe,prompt),prompt);
    status();
  } catch(error) {status(request.signal.aborted?'':translatedError(error.message));}
  finally {propRequest=undefined;syncModelActions();}
};
$('prop-save').onclick=()=>{
  saveProject({kind:'model',name:currentModel.recipe.title,...currentModel},()=>status('Model projelere kaydedildi.'));
};
async function exportModel(kind,action) {
  downloading=true;syncModelActions();
  try {await action();}
  catch(error) {status(t('{type} indirilemedi. {reason}',{type:kind,reason:translatedError(error.message)}));}
  finally {downloading=false;syncModelActions();}
}
exportButton.onclick=()=>exportModel('GLB',()=>propViewer.download());
pngButton.onclick=()=>exportModel('PNG',async()=>downloadFile(await propViewer.capture(),'kent-atlasi-model.png'));
