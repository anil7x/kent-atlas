import {messages} from './messages.js';
import {onPreferencesChanged,preferences} from './preferences.js';
const numberFormats=new Map();

export function t(source,values={}) {
  const translation=messages[source]?.[preferences.language]??source;
  return translation.replace(/\{(\w+)\}/g,(key,name)=>Object.hasOwn(values,name)?values[name]:key);
}

export function translatedError(message) {
  const area=/^Bu planla en fazla ([\d.]+) km² oluşturabilirsin\.$/.exec(message);
  if(area) return t('Bu planla en fazla {limit} km² oluşturabilirsin.',{limit:formatNumber(Number(area[1]))});
  const projects=/^En fazla (\d+) proje kaydedebilirsin\.$/.exec(message);
  if(projects) return t('En fazla {limit} proje kaydedebilirsin.',{limit:formatNumber(Number(projects[1]))});
  return t(message);
}

export function formatNumber(value,maximumFractionDigits=2) {
  const key=`${preferences.language}/${maximumFractionDigits}`;
  if(!numberFormats.has(key)) numberFormats.set(key,new Intl.NumberFormat(preferences.language,{maximumFractionDigits}));
  return numberFormats.get(key).format(value);
}

export function localizeDocument() {
  const bindings=[];
  const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
  for(let node=walker.nextNode();node;node=walker.nextNode()) {
    const source=node.nodeValue.trim(), original=node.nodeValue;
    if(Object.hasOwn(messages,source)) bindings.push([node,'nodeValue',original,source]);
  }
  const attributes=['aria-label','title','placeholder'];
  for(const element of document.querySelectorAll(attributes.map(name=>`[${name}]`).join(','))) {
    for(const name of attributes) {
      const source=element.getAttribute(name);
      if(Object.hasOwn(messages,source)) bindings.push([element,name,source,source]);
    }
  }
  function render() {
    document.documentElement.lang=preferences.language;
    document.title=t('Kent Atlası — Haritadan 3B sahneye');
    document.querySelector('.brand-name b').textContent=preferences.language==='tr'?'Atlası':'Atlas';
    for(const [node,name,original,source] of bindings) {
      const translated=original.replace(source,t(source));
      if(name==='nodeValue') node.nodeValue=translated;
      else node.setAttribute(name,translated);
    }
  }
  render();
  onPreferencesChanged((next,previous)=>{if(next.language!==previous.language) render();});
}
