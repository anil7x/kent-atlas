import {LANGUAGES,onPreferencesChanged,preferences,updatePreferences} from './preferences.js';

const $=id=>document.getElementById(id);

export function mountSettings() {
  const dialog=$('settings-dialog'), language=$('settings-language');
  for(const [value,label] of Object.entries(LANGUAGES)) {
    const option=new Option(label,value);
    option.lang=value;
    language.append(option);
  }
  function sync() {
    const root=document.documentElement;
    root.dataset.theme=preferences.theme;
    root.dataset.motion=preferences.motion?'on':'off';
    document.querySelector('meta[name="theme-color"]').content={day:'#f6f7f1',night:'#172126',metal:'#ced6db'}[preferences.theme];
    language.value=preferences.language;
    $('settings-startup').value=preferences.startup;
    $('settings-motion').checked=preferences.motion;
    $('settings-labels').checked=preferences.labels;
    dialog.querySelector(`input[name="theme"][value="${preferences.theme}"]`).checked=true;
  }
  $('open-settings').onclick=$('workspace-settings').onclick=()=>dialog.showModal();
  language.onchange=()=>updatePreferences({language:language.value});
  $('settings-startup').onchange=event=>updatePreferences({startup:event.target.value});
  $('settings-motion').onchange=event=>updatePreferences({motion:event.target.checked});
  $('settings-labels').onchange=event=>updatePreferences({labels:event.target.checked});
  dialog.addEventListener('change',event=>{
    if(event.target.name==='theme') updatePreferences({theme:event.target.value});
  });
  sync();
  onPreferencesChanged(sync);
}
