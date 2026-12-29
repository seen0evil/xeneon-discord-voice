'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createPreferences} = require('../../local/preferences.cjs');

const key = 'a'.repeat(20);
const ids = Array.from({length:1001},(_,i) => String(1000000000000000 + i));
const [a,b,c] = ids;
const crop = (channel, token='QUJD') => ({channel,token});
const look = {image:'local-abc',full:true,dim:45,panelView:{x:0,y:1,z:2.5},fullView:null};
const legacy = {starredPeople:[a,b],preferredServers:[b,c],mirrorAreas:[crop(a)],dimVideo:false,appearance:look};

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(),'discord-voice-prefs-'));
  t.after(() => fs.rmSync(root,{recursive:true,force:true}));
  return path.join(root,'app','preferences.json');
}

test('migration merges distinct legacy pages once and leaves existing choices intact', () => {
  const store = createPreferences({key});
  const initial = store.read();
  assert.deepEqual(initial.values,{});
  assert.match(initial.revision,/^[a-f0-9]{32}$/);
  assert.deepEqual(store.update({import:{}}),initial);
  const first = store.update({import:legacy});
  assert.notEqual(first.revision,initial.revision);
  assert.deepEqual(first.values,legacy);
  const other = {starredPeople:[b,c],preferredServers:ids.slice(0,8),dimVideo:true,
    appearance:{...look,dim:0},mirrorAreas:[crop(a,'REVG'),crop(b)]};
  const both = store.update({import:other});
  assert.deepEqual(both.values,{...legacy,starredPeople:[a,b,c],preferredServers:[b,c,a,...ids.slice(3,8)],
    mirrorAreas:[crop(a),crop(b)]});
  assert.equal(store.revision,both.revision);
  assert.deepEqual(store.update({import:legacy}),both);
  assert.deepEqual(store.update({import:other}),both);
});

test('absolute edits are idempotent and stale pages cannot restore cleared choices', () => {
  const store = createPreferences({key});
  store.update({import:legacy});
  const original = {...look,image:'original',originalFor:'local-abc'};
  for (const change of [{starredPeople:{id:a,starred:false}}, {preferredServers:[]},
    {mirrorAreas:crop(a,'')}, {dimVideo:true}, {appearance:original}]) {
    const saved = store.update(change);
    assert.deepEqual(store.update(change),saved);
  }
  const edited = store.read();
  assert.deepEqual(edited.values,{starredPeople:[b],preferredServers:[],mirrorAreas:[],dimVideo:true,appearance:original});
  assert.deepEqual(store.update({import:legacy}),edited);
  store.update({starredPeople:{id:a,starred:true}});
  store.update({mirrorAreas:crop(a,'REVG')});
  const {values} = store.update({import:{...legacy,starredPeople:[a,b,c],mirrorAreas:[crop(a),crop(b)]}});
  assert.deepEqual(values.starredPeople,[b,a,c]);
  assert.deepEqual(values.mirrorAreas,[crop(a,'REVG'),crop(b)]);
  assert.deepEqual(values.preferredServers,[]);
});

test('limits stars, prioritizes recent manual crops and returns independent snapshots', () => {
  const store = createPreferences({key});
  const list = ids.slice(0,10).map(channel=>crop(channel));
  const saved = store.update({import:{starredPeople:ids.slice(0,1000),mirrorAreas:list}});
  saved.values.starredPeople.length = 0;
  list[0].token = 'mutated';
  assert.equal(store.read().values.starredPeople.length,1000);
  assert.deepEqual(store.read().values.mirrorAreas[0],crop(a));
  assert.throws(()=>store.update({starredPeople:{id:ids[1000],starred:true}}),TypeError);
  const choice = crop(ids[10]);
  const updated = store.update({mirrorAreas:choice});
  choice.token = '';
  assert.deepEqual(store.read(),updated);
  assert.deepEqual(updated.values.mirrorAreas,[ids[10],...ids.slice(0,9)].map(channel=>crop(channel)));
});

test('rejects credentials, unknown fields, malformed IDs, tokens and artwork without partial changes', () => {
  const store = createPreferences({key});
  const initial = store.update({import:legacy});
  for (const input of [null,{},[],{pairedKey:key},{file:'anything'},{dimVideo:1},{dimVideo:false,preferredServers:[]},
    {import:{view:'call'}},{import:{starredPeople:ids}},{import:{mirrorAreas:ids.slice(0,11).map(channel=>crop(channel))}},
    {import:{preferredServers:[a],mirrorAreas:[crop(a,'')]}},{import:{mirrorAreas:[crop(a),crop(a)]}},
    {starredPeople:[a]},{starredPeople:{id:1,starred:true}},{starredPeople:{id:a,starred:true,name:'Member'}},
    {preferredServers:[a,a]},{preferredServers:ids.slice(0,9)},{preferredServers:['1234']},
    {mirrorAreas:crop('bad')},{mirrorAreas:crop(a,'QQ')},{mirrorAreas:crop(a,'YR==')},{mirrorAreas:crop(a,'A'.repeat(2052))},
    {appearance:{...look,image:'file:///C:/private.jpg'}},{appearance:{...look,image:'preview'}},
    {appearance:{...look,originalFor:'file:///C:/private.jpg'}},{appearance:{...look,dim:81}},
    {appearance:{...look,fullView:{x:0,y:1,z:Infinity}}},{appearance:{...look,panelView:{x:-1,y:0,z:1}}},
    {appearance:{...look,fullView:{x:0,y:1,z:1,url:'https://invalid/'}}},JSON.parse('{"__proto__":{}}')]) {
    assert.throws(()=>store.update(input),TypeError);
  }
  assert.deepEqual(store.read(),initial);
});

test('data and removals survive restart, scoped to one pairing with no key or startup writes', t => {
  const file = fixture(t);
  const waiting = createPreferences({key,file}), store = createPreferences({key,file});
  assert.deepEqual(store.read().values,{});
  assert.ok(!fs.existsSync(path.dirname(file)));
  store.update({import:legacy});
  store.update({starredPeople:{id:a,starred:false}});
  store.update({preferredServers:[]});
  const last = store.update({mirrorAreas:crop(a,'')});
  const persisted = fs.readFileSync(file,'utf8');
  assert.ok(!persisted.includes(key));
  assert.deepEqual(fs.readdirSync(path.dirname(file)),[path.basename(file)]);
  assert.notEqual(waiting.revision,last.revision);
  assert.deepEqual(waiting.update({import:legacy}).values,last.values);
  const reset = createPreferences({key:'b'.repeat(20),file});
  assert.deepEqual(reset.read().values,{});
  assert.equal(fs.readFileSync(file,'utf8'),persisted);
  reset.update({dimVideo:true});
  assert.deepEqual(createPreferences({key,file}).read().values,{});
});

test('bad files are ignored and failed replacement leaves memory and revision unchanged', t => {
  const file = fixture(t);
  createPreferences({key,file}).update({dimVideo:true});
  const original = JSON.parse(fs.readFileSync(file,'utf8'));
  for (const content of ['{', JSON.stringify({...original,values:{pairedKey:key}}), ' '.repeat(140000)]) {
    fs.writeFileSync(file,content);
    assert.deepEqual(createPreferences({key,file}).read().values,{});
    assert.equal(fs.readFileSync(file,'utf8'),content);
  }
  fs.unlinkSync(file);
  fs.mkdirSync(file);
  const store = createPreferences({key,file}), initial = store.read();
  assert.throws(()=>store.update({dimVideo:true}),err=>!(err instanceof TypeError));
  assert.deepEqual(store.read(),initial);
  assert.deepEqual(fs.readdirSync(path.dirname(file)),[path.basename(file)]);
});
