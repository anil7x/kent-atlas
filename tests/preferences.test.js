import assert from 'node:assert/strict';
import test from 'node:test';
import {messages} from '../src/messages.js';
import {DEFAULT_PREFERENCES,LANGUAGES,updatePreferences,validatePreferences} from '../src/preferences.js';
import {formatNumber,t,translatedError} from '../src/localization.js';

test('new and malformed settings fall back to English and the day theme',()=>{
  assert.deepEqual(validatePreferences(null),DEFAULT_PREFERENCES);
  assert.deepEqual(validatePreferences({language:'it',theme:'invalid',startup:'invalid'}),DEFAULT_PREFERENCES);
  assert.deepEqual(validatePreferences({language:'de',theme:'metal',startup:'map',motion:false,labels:false}),{
    language:'de',theme:'metal',startup:'map',motion:false,labels:false,
  });
});

test('every catalog entry has all requested translations and preserves its placeholders',()=>{
  const tokens=value=>value.match(/\{\w+\}/g)?.sort()??[];
  for(const [source,translations] of Object.entries(messages)) {
    for(const language of Object.keys(LANGUAGES).filter(key=>key!=='tr')) {
      const translated=translations[language];
      assert.ok(translated,`${language}: ${source}`);
      assert.deepEqual(tokens(translated),tokens(source),`${language}: ${source}`);
    }
  }
});

test('switching languages updates interface text and numeric formatting',()=>{
  try {
    assert.equal(t('Ayarlar'),'Settings');
    updatePreferences({language:'tr'});
    assert.equal(t('Ayarlar'),'Ayarlar');
    assert.equal(formatNumber(6.58),'6,58');
    updatePreferences({language:'zh'});
    assert.equal(t('Aşama {step} / 3',{step:2}),'阶段 2 / 3');
    assert.equal(translatedError('Bu planla en fazla 25 km² oluşturabilirsin.'),'此套餐最多支持 25 平方公里。');
  } finally {updatePreferences(DEFAULT_PREFERENCES);}
});
