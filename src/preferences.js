export const LANGUAGES={en:'English',tr:'Türkçe',ru:'Русский',de:'Deutsch',es:'Español',zh:'简体中文'};
export const DEFAULT_PREFERENCES=Object.freeze({language:'en',theme:'day',motion:true,startup:'home',labels:true});
const key='kent-atlasi-preferences-v1';

export function validatePreferences(value) {
  return {
    language:Object.hasOwn(LANGUAGES,value?.language)?value.language:'en',
    theme:['day','night','metal'].includes(value?.theme)?value.theme:'day',
    motion:value?.motion!==false,
    startup:value?.startup==='map'?'map':'home',
    labels:value?.labels!==false,
  };
}

function load() {
  try {return validatePreferences(JSON.parse(globalThis.localStorage.getItem(key)));}
  catch {return {...DEFAULT_PREFERENCES};}
}

export let preferences=load();
const listeners=new Set();

export function updatePreferences(changes) {
  const previous=preferences;
  preferences=validatePreferences({...preferences,...changes});
  try {globalThis.localStorage.setItem(key,JSON.stringify(preferences));}
  catch { /* Apply changes for this session when storage is unavailable. */ }
  for(const listener of listeners) listener(preferences,previous);
}

export function onPreferencesChanged(listener) {listeners.add(listener);}
