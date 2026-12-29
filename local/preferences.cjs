'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {createHmac, randomBytes} = require('node:crypto');
const {isDeepStrictEqual} = require('node:util');

const maxStars = 1000, maxServers = 8, maxAreas = 10;
const fields = ['starredPeople','preferredServers','dimVideo','mirrorAreas','appearance'];
const id = value => typeof value === 'string' && /^[1-9]\d{15,19}$/.test(value);
const tag = value => typeof value === 'string' && /^local-[0-9a-z]{1,7}$/.test(value);
const revision = () => randomBytes(16).toString('hex');
function check(ok) {
  if (!ok) throw new TypeError('Invalid widget preferences.');
}
function keys(value, allowed) {
  check(value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype);
  const names = Object.keys(value);
  check(names.every(name => allowed.includes(name)));
  return names;
}
function ids(list, limit) {
  check(Array.isArray(list) && list.length <= limit && new Set(list).size === list.length);
  for (const value of list) check(id(value));
}
function area(value, allowClear = false) {
  keys(value, ['channel','token']);
  const {channel,token} = value;
  check(id(channel) && typeof token === 'string');
  if (allowClear && token === '') return;
  check(token.length <= 2048 && /^[A-Za-z0-9+/]+={0,2}$/.test(token) &&
    Buffer.from(token,'base64').toString('base64') === token);
}
function appearance(value) {
  keys(value, ['image','full','dim','panelView','fullView','originalFor']);
  check(value.image === 'original' || tag(value.image));
  if ('originalFor' in value) check(value.image === 'original' && tag(value.originalFor));
  check(typeof value.full === 'boolean' && Number.isInteger(value.dim) && value.dim >= 0 && value.dim <= 80);
  for (const view of [value.panelView,value.fullView]) {
    if (view === null) continue;
    keys(view, ['x','y','z']);
    const {x,y,z} = view;
    check([x,y,z].every(Number.isFinite) && x >= 0 && x <= 1 && y >= 0 && y <= 1 && z >= 1 && z <= 100);
  }
}
function validate(values) {
  keys(values, fields);
  if ('starredPeople' in values) ids(values.starredPeople,maxStars);
  if ('preferredServers' in values) ids(values.preferredServers,maxServers);
  if ('dimVideo' in values) check(typeof values.dimVideo === 'boolean');
  if ('appearance' in values) appearance(values.appearance);
  if ('mirrorAreas' in values) {
    const list = values.mirrorAreas;
    check(Array.isArray(list) && list.length <= maxAreas);
    for (const item of list) area(item);
    check(new Set(list.map(item => item.channel)).size === list.length);
  }
}

// Distinct pages can migrate in either order. A stale page must never undo
// an explicit unstar, forgotten crop or replacement server list.
function migrate(state, legacy) {
  validate(legacy);
  const v = state.values;
  if (legacy.starredPeople && state.removedStars) {
    const stars = new Set(v.starredPeople), removed = new Set(state.removedStars);
    for (const person of legacy.starredPeople) if (!removed.has(person) && stars.size < maxStars) stars.add(person);
    v.starredPeople = [...stars];
  }
  if (legacy.preferredServers && !state.serversSaved) {
    v.preferredServers = [...new Set([...(v.preferredServers || []), ...legacy.preferredServers])].slice(0,maxServers);
  }
  if (legacy.mirrorAreas && state.removedAreas) {
    const list = v.mirrorAreas ??= [];
    for (const item of legacy.mirrorAreas) {
      if (list.length < maxAreas && !state.removedAreas.includes(item.channel) &&
          !list.some(row => row.channel === item.channel)) list.push(item);
    }
  }
  for (const name of ['dimVideo','appearance']) if (name in legacy) v[name] ??= legacy[name];
}
function removed(list, value) {
  // Bound migration metadata. Once full, close that import entirely.
  if (!list || list.includes(value)) return list;
  return list.length < maxStars ? [...list,value] : null;
}
function apply(state, body) {
  const names = keys(body, [...fields,'import']);
  check(names.length === 1);
  const [name] = names, value = body[name], v = state.values;
  if (name === 'import') return migrate(state,value);
  if (name === 'starredPeople') {
    keys(value, ['id','starred']);
    check(id(value.id) && typeof value.starred === 'boolean');
    const stars = new Set(v.starredPeople);
    if (value.starred) stars.add(value.id);
    else {
      stars.delete(value.id);
      state.removedStars = removed(state.removedStars,value.id);
    }
    check(stars.size <= maxStars);
    v.starredPeople = [...stars];
  } else if (name === 'mirrorAreas') {
    area(value,true);
    const list = (v.mirrorAreas || []).filter(item => item.channel !== value.channel);
    if (value.token) list.unshift(value);
    else state.removedAreas = removed(state.removedAreas,value.channel);
    if (list.length > maxAreas) state.removedAreas = removed(state.removedAreas,list.pop().channel);
    v.mirrorAreas = list;
  } else {
    validate(body);
    if (name === 'preferredServers') state.serversSaved = true;
    v[name] = value;
  }
}

function load(file, scope) {
  if (file) try {
    const stat = fs.statSync(file);
    check(stat.isFile() && stat.size <= 128 * 1024);
    const data = JSON.parse(fs.readFileSync(file,'utf8'));
    keys(data, ['scope','values','serversSaved','removedStars','removedAreas']);
    check(data.scope === scope && typeof data.serversSaved === 'boolean');
    validate(data.values);
    for (const list of [data.removedStars,data.removedAreas]) if (list !== null) ids(list,maxStars);
    return data;
  } catch { /* Missing, unreadable, malformed or from a prior pairing. */ }
  return {scope,values:{},serversSaved:false,removedStars:[],removedAreas:[]};
}
function persist(file, state) {
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const temp = file + '.' + revision() + '.tmp';
  try {
    fs.writeFileSync(temp,JSON.stringify(state),{flag:'wx',mode:0o600,flush:true});
    fs.renameSync(temp,file);
  } catch (error) {
    if (error.code !== 'EEXIST') try { fs.unlinkSync(temp); } catch {}
    throw error;
  }
}

function createPreferences({key,file}) {
  check(typeof key === 'string' && /^[0-9a-f]{20}$/.test(key));
  check(file === undefined || (typeof file === 'string' && path.isAbsolute(file)));
  const scope = createHmac('sha256',key).update('DiscordVoice/preferences/v1').digest('hex');
  let state, current = revision();
  // A second tray may be waiting for the bridge port. Read only once in use.
  function read() {
    state ??= load(file,scope);
    return {revision:current,values:structuredClone(state.values)};
  }
  function update(body) {
    const next = structuredClone(state ??= load(file,scope));
    apply(next,body);
    if (!isDeepStrictEqual(state,next)) {
      if (file) persist(file,next);
      state = structuredClone(next);
      current = revision();
    }
    return read();
  }
  return {get revision() { return current; }, read, update};
}
module.exports = {createPreferences};
