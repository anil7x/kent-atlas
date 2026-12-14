import {areaKm2} from './geo.js';
import {createProjectStore,PROJECT_FILE_LIMIT} from './projects.js';
import {formatNumber,t,translatedError} from './localization.js';
import {onPreferencesChanged,preferences} from './preferences.js';

const $=id=>document.getElementById(id);
const dialog=$('projects-dialog'), editor=$('project-edit-dialog');
const typeNames={map:'Harita',model:'Model'};
const store=createProjectStore({
  getItem:key=>localStorage.getItem(key),
  setItem:(key,value)=>localStorage.setItem(key,value),
});
let filter='all', edit, handlers;

function status(message='',error=false) {
  const output=$('projects-status');
  output.hidden=!message;
  output.textContent=translatedError(message);
  output.classList.toggle('error',error);
}

function editProject(title,action,name,submit) {
  const input=$('project-name'), deleting=action==='Sil';
  $('project-edit-title').textContent=t(title);
  $('project-edit-submit').textContent=t(action);
  $('project-edit-submit').classList.toggle('danger',deleting);
  $('project-edit-error').hidden=true;
  $('project-confirm').hidden=!deleting;
  $('project-confirm').textContent=deleting?t('“{name}” projesini bu tarayıcıdan silmek istiyor musun?',{name}):'';
  input.hidden=input.disabled=deleting;
  editor.querySelector('label').hidden=deleting;
  input.value=name.slice(0,80);
  edit=submit;
  editor.showModal();
  if(!deleting) input.select();
}

$('project-edit').onsubmit=event=>{
  event.preventDefault();
  try {
    edit($('project-name').value);
    editor.close();
  } catch(error) {
    $('project-edit-error').textContent=translatedError(error.message);
    $('project-edit-error').hidden=false;
  }
};

function button(label,action,className) {
  const item=document.createElement('button');
  item.type='button';item.textContent=t(label);item.className=className;
  item.onclick=action;
  return item;
}

function row(project,dates) {
  const item=document.createElement('li'), primary=document.createElement('div');
  const name=document.createElement('strong'), detail=document.createElement('span');
  const group=document.createElement('div');
  primary.className='project-row-info';group.className='project-row-actions';
  name.textContent=project.name;
  const size=project.kind==='map'?`${formatNumber(project.generatedMap?.area??areaKm2(project.bounds),4)} km²`:t('{count} parça',{count:formatNumber(project.recipe.parts.length)});
  const date=dates.format(project.updated);
  detail.textContent=`${t(typeNames[project.kind])} · ${size} · ${date}`;
  primary.append(name,detail);
  const open=button('Aç',async()=>{
    dialog.close();
    try {await handlers[project.kind](project);}
    catch(error) {openProjectLibrary();status(error.message,true);}
  },'project-open');
  const rename=button('Ad değiştir',()=>editProject('Projenin adını değiştir','Kaydet',project.name,name=>{
    store.rename(project.id,name); render(); status('Proje adı değiştirildi.');
  }),'project-secondary');
  const remove=button('Sil',()=>editProject('Projeyi sil','Sil',project.name,()=>{
    store.remove(project.id); render(); status('Proje silindi.');
  }),'project-secondary');
  for(const action of [open,rename,remove]) action.setAttribute('aria-label',`${project.name} · ${action.textContent}`);
  group.append(open,rename,remove);
  item.append(primary,group);
  return item;
}

function render() {
  const container=$('projects-list'), empty=$('projects-empty');
  try {
    const all=store.list();
    const locale=preferences.language;
    const query=$('projects-search').value.trim().toLocaleLowerCase(locale);
    const matches=all.filter(project=>(filter==='all'||project.kind===filter)&&project.name.toLocaleLowerCase(locale).includes(query));
    const dates=new Intl.DateTimeFormat(locale,{dateStyle:'medium'});
    container.replaceChildren(...matches.map(project=>row(project,dates)));
    empty.hidden=matches.length>0;
    empty.textContent=t(all.length?'Bu aramaya uygun proje bulunamadı.':'Bir harita alanı veya 3B model kaydettiğinde burada görünecek.');
    $('projects-backup').disabled=!all.length;
  } catch {
    container.replaceChildren();
    empty.hidden=true;
    $('projects-backup').disabled=true;
    status('Projeler bu tarayıcıda okunamadı.',true);
  }
}

export function openProjectLibrary() {
  status();render();
  if(!dialog.open) dialog.showModal();
}

export function saveProject(project,done) {
  editProject('Projeyi kaydet','Kaydet',project.name,name=>{
    const saved=store.add({...project,name});
    done(saved);
  });
}

export function connectProjectLibrary(openers) {
  handlers=openers;
  onPreferencesChanged((next,previous)=>{if(dialog.open&&next.language!==previous.language) render();});
  $('open-projects').onclick=$('workspace-projects').onclick=openProjectLibrary;
  $('projects-search').oninput=render;
  const filters=dialog.querySelectorAll('[data-project-filter]');
  for(const button of filters) button.onclick=()=>{
    filter=button.dataset.projectFilter;
    for(const item of filters) item.setAttribute('aria-pressed',String(item===button));
    render();
  };
  $('projects-import').onclick=()=>$('projects-file').click();
  $('projects-file').onchange=async event=>{
    const input=event.target, file=input.files[0];
    if(!file) return;
    try {
      if(file.size>PROJECT_FILE_LIMIT) throw new Error('Proje dosyası çok büyük.');
      const count=store.restore(await file.text());
      status(count?t('{count} yeni proje yüklendi.',{count:formatNumber(count)}):'Yeni proje bulunamadı.');
      render();
    } catch(error) {status(error instanceof SyntaxError?'Proje dosyası geçersiz.':error.message,true);}
    finally {input.value='';}
  };
  $('projects-backup').onclick=()=>{
    try {downloadFile(new Blob([store.backup()],{type:'application/json'}),'kent-atlasi-projeler.json');}
    catch(error) {status(error.message,true);}
  };
}

export function downloadFile(blob,filename) {
  const link=document.createElement('a'), url=URL.createObjectURL(blob);
  link.href=url;link.download=filename;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),20000);
}
