/* kernel.js - storage, virtual file system, permissions, notifications, audio, app manager */
'use strict';
const OS = window.OS = { build: { name: 'Arnold OS', maker: 'SAMSOFT', version: '1.4', api: 31, number: 'ARNOLD.SAMSOFT', kernel: '5.10.web', patch: 'December 2026' } };
const ROOT = '/storage/emulated/0';
OS.ROOT = ROOT;

/* ---------- events ---------- */
const bus = {};
OS.on = (type, fn) => { (bus[type] = bus[type] || new Set()).add(fn); return () => bus[type].delete(fn); };
OS.emit = (type, data) => { [...(bus[type] || [])].forEach(fn => { try { fn(data); } catch (e) { console.error(e); } }); };

/* ---------- persisted state ---------- */
const memory = {};
const LS = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return memory[k] ?? null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { memory[k] = v; return false; } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* storage blocked */ } delete memory[k]; },
  keys() { try { return Object.keys(localStorage); } catch (e) { return Object.keys(memory); } }
};
const DEFAULTS = {
  dark: false, accent: 'wallpaper', wallpaper: 'blobs', brightness: 100, volume: 70, fontScale: 1, timeout: 120,
  wifi: true, bluetooth: false, airplane: false, dnd: false, nav: 'buttons', cols: 4, clockWidget: true, infoWidget: true, unit: 'C',
  lock: null, home: ['settings', 'clock', 'calculator', 'notes'], dock: ['files', 'gallery', 'camera', 'appstore'],
  installed: {}, perms: {}, appData: {}, notifications: [], seeded: false
};
OS.fresh = !LS.get('a12:state');   /* nothing saved in this browser yet */
let saved = {};
try { saved = JSON.parse(LS.get('a12:state') || '{}'); } catch (e) { saved = {}; }
const state = OS.state = Object.assign(JSON.parse(JSON.stringify(DEFAULTS)), saved);
let saveTimer = 0;
OS.resetting = false;
OS.flush = () => {
  clearTimeout(saveTimer);
  if (!OS.resetting) {
    if (!LS.set('a12:state', JSON.stringify(state))) console.warn('State is only kept in memory');
    LS.set('a12:rev', String((+LS.get('a12:rev') || 0) + 1));   /* counts every save, so a newer copy can be told from an older one */
  }
};
/* Home layout is a list of pages. Older saves had a single "home" list. */
if (!Array.isArray(state.pages)) state.pages = [[...state.home, 'browser'], []];
delete state.home;
if (!Array.isArray(state.widgets)) state.widgets = [
  state.clockWidget && { id: 'w-clock', type: 'clock', size: 'small', page: 0 },
  state.infoWidget && { id: 'w-weather', type: 'weather', size: 'small', page: 0 }
].filter(Boolean);
OS.save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(OS.flush, 150); };
OS.set = (key, value) => { state[key] = value; OS.save(); OS.emit('settings', key); };
window.addEventListener('pagehide', OS.flush);

OS.appData = id => ({
  get(key, fallback) { const d = state.appData[id]; return d && key in d ? JSON.parse(JSON.stringify(d[key])) : fallback; },
  set(key, value) { (state.appData[id] = state.appData[id] || {})[key] = value; OS.save(); }
});

/* ---------- virtual file system (IndexedDB, localStorage fallback) ---------- */
const nodes = new Map();
let db = null;
function openDB() {
  return new Promise(resolve => {
    if (!window.indexedDB) return resolve(null);
    const timer = setTimeout(() => resolve(null), 3000);
    try {
      const req = indexedDB.open('a12-web-os', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('nodes', { keyPath: 'path' });
      req.onsuccess = () => { clearTimeout(timer); resolve(req.result); };
      req.onerror = () => { clearTimeout(timer); resolve(null); };
    } catch (e) { clearTimeout(timer); resolve(null); }
  });
}
function transact(fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('nodes', 'readwrite');
    fn(tx.objectStore('nodes'));
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('Storage write failed'));
  });
}
async function commit(puts, dels = []) {
  if (db) await transact(s => { dels.forEach(p => s.delete(p)); puts.forEach(n => s.put(n)); });
  else {
    dels.forEach(p => LS.del('a12fs:' + p));
    for (const n of puts) if (!LS.set('a12fs:' + n.path, JSON.stringify(n))) throw new Error('Storage is full');
  }
  dels.forEach(p => nodes.delete(p));
  puts.forEach(n => nodes.set(n.path, n));
  OS.emit('fs');
}
const parent = p => p.slice(0, p.lastIndexOf('/')) || '/';
const base = p => p.slice(p.lastIndexOf('/') + 1);
const join = (dir, name) => (dir === '/' ? '' : dir) + '/' + name;
const sizeOf = data => data.startsWith('data:') ? Math.floor((data.length - data.indexOf(',') - 1) * 3 / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0) : new Blob([data]).size;
const FS = OS.fs = {
  parent, base, join,
  mode: () => db ? 'IndexedDB' : 'localStorage',
  stat: p => nodes.get(p) || null,
  exists: p => nodes.has(p),
  list(dir) {
    return [...nodes.values()].filter(n => n.path !== '/' && parent(n.path) === dir)
      .sort((a, b) => (a.type === b.type ? base(a.path).localeCompare(base(b.path)) : a.type === 'dir' ? -1 : 1));
  },
  walk: dir => [...nodes.values()].filter(n => n.type === 'file' && n.path.startsWith(dir + '/')),
  read(p) { const n = nodes.get(p); if (!n || n.type !== 'file') throw new Error('File not found: ' + p); return n.data; },
  validName(name) {
    name = String(name || '').trim();
    if (!name || name === '.' || name === '..' || /[\/\\\0]/.test(name)) throw new Error('Invalid name');
    return name;
  },
  unique(path) {
    if (!nodes.has(path)) return path;
    const dir = parent(path), name = base(path), dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
    let i = 1;
    while (nodes.has(join(dir, `${stem} (${i})${ext}`))) i++;
    return join(dir, `${stem} (${i})${ext}`);
  },
  async mkdir(path) {
    const add = [];
    for (let p = path; p !== '/' && !nodes.has(p); p = parent(p)) add.unshift({ path: p, type: 'dir', mtime: Date.now() });
    for (let p = path; p !== '/'; p = parent(p)) if (nodes.get(p)?.type === 'file') throw new Error('A file is in the way');
    if (add.length) await commit(add);
  },
  async write(path, data, mime = 'text/plain') {
    if (nodes.get(path)?.type === 'dir') throw new Error('A folder has that name');
    await FS.mkdir(parent(path));
    await commit([{ path, type: 'file', data, mime, size: sizeOf(data), mtime: Date.now() }]);
    return path;
  },
  async remove(path) {
    await commit([], [...nodes.keys()].filter(p => p === path || p.startsWith(path + '/')));
  },
  async transfer(from, to, keep) {
    if (from === to) return to;
    if (!nodes.has(from)) throw new Error('Source not found');
    if (to.startsWith(from + '/')) throw new Error('Cannot put a folder inside itself');
    if (nodes.has(to)) throw new Error('An item with that name already exists');
    if (nodes.get(parent(to))?.type !== 'dir') throw new Error('Destination folder not found');
    const moved = [...nodes.keys()].filter(p => p === from || p.startsWith(from + '/'));
    await commit(moved.map(p => Object.assign({}, nodes.get(p), { path: to + p.slice(from.length) })), keep ? [] : moved);
    return to;
  },
  rename: (path, name) => FS.transfer(path, join(parent(path), FS.validName(name))),
  move: (path, dir) => FS.transfer(path, FS.unique(join(dir, base(path)))),
  copy: (path, dir) => FS.transfer(path, FS.unique(join(dir, base(path))), true),
  usage() {
    const u = { Images: 0, Audio: 0, Documents: 0, Downloads: 0, Other: 0, Cache: 0, 'App data': 0 };
    for (const n of nodes.values()) {
      if (n.type !== 'file') continue;
      if (n.path.startsWith('/data/cache/')) u.Cache += n.size;
      else if (n.mime.startsWith('image/')) u.Images += n.size;
      else if (n.mime.startsWith('audio/')) u.Audio += n.size;
      else if (n.path.startsWith(ROOT + '/Downloads/')) u.Downloads += n.size;
      else if (n.mime.startsWith('text/') || n.mime === 'application/json') u.Documents += n.size;
      else u.Other += n.size;
    }
    u['App data'] = new Blob([JSON.stringify([state.appData, state.installed])]).size;
    return u;
  },
  async init() {
    db = await openDB();
    if (db) {
      const all = await new Promise((res, rej) => {
        const r = db.transaction('nodes').objectStore('nodes').getAll();
        r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
      });
      all.forEach(n => nodes.set(n.path, n));
    } else {
      LS.keys().filter(k => k.startsWith('a12fs:')).forEach(k => { const n = JSON.parse(LS.get(k)); nodes.set(n.path, n); });
    }
    for (const d of ['DCIM/Camera', 'Pictures', 'Downloads', 'Documents', 'Music']) await FS.mkdir(`${ROOT}/${d}`);
  },
  async wipe() {
    if (db) await transact(s => s.clear());
    nodes.clear();
  }
};
/* Recycle bin: deleted items move outside shared storage until emptied. */
FS.trash = async path => {
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  await FS.mkdir('/data/trash');
  await FS.transfer(path, '/data/trash/' + id);
  state.trash = [{ id, from: path, time: Date.now() }, ...(state.trash || [])];
  OS.save();
};
FS.restore = async id => {
  const item = (state.trash || []).find(t => t.id === id);
  if (!item || !FS.exists('/data/trash/' + id)) throw new Error('That item is gone');
  await FS.mkdir(parent(item.from));
  const to = await FS.transfer('/data/trash/' + id, FS.unique(item.from));
  state.trash = state.trash.filter(t => t.id !== id);
  OS.save();
  return to;
};
FS.purge = async id => {
  await FS.remove('/data/trash/' + id);
  state.trash = (state.trash || []).filter(t => t.id !== id);
  OS.save();
};
OS.backup = () => JSON.stringify({
  format: 'a12-backup', version: 1, rev: +LS.get('a12:rev') || 0, state,
  files: [...nodes.values()].filter(n => !n.path.startsWith('/data/cache')),
  html: Object.fromEntries(LS.keys().filter(k => k.startsWith('a12html:')).map(k => [k, LS.get(k)]))
});
OS.parseBackup = text => {
  let b;
  try { b = JSON.parse(text); } catch (e) { throw new Error('That is not a backup file'); }
  const ok = b?.format === 'a12-backup' && b.state && Array.isArray(b.files) &&
    b.files.every(n => typeof n.path === 'string' && n.path.startsWith('/') && (n.type === 'dir' || (typeof n.data === 'string' && typeof n.mime === 'string')));
  if (!ok) throw new Error('That is not a backup file');
  return b;
};
OS.restoreBackup = async b => {
  const previous = [...nodes.values()];
  OS.resetting = true; /* stop the running state from overwriting the restored one */
  try {
    await FS.wipe();
    await commit(b.files);
  } catch (e) {
    await FS.wipe(); await commit(previous); OS.resetting = false;
    throw new Error('Restore failed, nothing was changed');
  }
  LS.keys().filter(k => k.startsWith('a12html:')).forEach(LS.del);
  Object.entries(b.html || {}).forEach(([k, v]) => { if (k.startsWith('a12html:')) LS.set(k, v); });
  LS.set('a12:state', JSON.stringify(b.state));
  LS.set('a12:rev', String(b.rev || 0));
  location.reload();
};
OS.cover = (title, sub) => {
  const cover = document.createElement('div');
  cover.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#000;color:#fff;display:flex;flex-direction:column;gap:10px;align-items:center;justify-content:center;font:600 18px system-ui;animation:fade .3s';
  cover.innerHTML = `<div>${title}</div><small style="opacity:.6;font-weight:400">${sub || 'Arnold OS will restart'}</small>`;
  document.body.append(cover);
};
const forgetWifi = async () => {
  try { const r = await (await fetch('/api/wifi/saved')).json(); for (const n of r.names || []) await fetch('/api/wifi', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Arnold': '1' }, body: JSON.stringify({ ssid: n, action: 'forget' }) }); } catch (e) { /* no Wi-Fi to forget */ }
};
/* Erase everything: the browser copy, the backup copy on this computer, and the mirrored files. */
OS.factoryReset = async (opts = {}) => {
  OS.resetting = true;   /* stops every save and backup from writing the old data back */
  OS.cover('Erasing everything…');
  try { await fetch('/api/factory-reset', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Arnold': '1' }, body: '{}' }); } catch (e) { /* no server copy to erase */ }
  if (opts.wifi) await forgetWifi();
  try { await FS.wipe(); } catch (e) { /* wiped below by deleting the database */ }
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('a12')) localStorage.removeItem(k); } catch (e) { /* ignore */ }
  try { if (indexedDB.databases) for (const d of await indexedDB.databases()) if (d.name && d.name.startsWith('a12')) indexedDB.deleteDatabase(d.name); } catch (e) { /* ignore */ }
  try { if (window.caches) for (const k of await caches.keys()) await caches.delete(k); } catch (e) { /* ignore */ }
  setTimeout(() => location.reload(), 700);
};
/* Erase only the chosen parts. sel = { settings, home, apps: [store app names], host: [.desktop files], data, files, wifi } */
OS.resetParts = async sel => {
  OS.cover('Resetting the selected items…', 'Your other data stays. Arnold OS will restart');
  const PROTECT = ['installed', 'perms', 'appData', 'notifications', 'pages', 'dock', 'widgets', 'folders', 'hostApps', 'trash', 'seeded', 'home'];
  try {
    for (const name of sel.apps || []) OS.store.uninstall(name);
    for (const file of sel.host || []) OS.removeHostApp ? OS.removeHostApp(file) : (state.hostApps = (state.hostApps || []).filter(a => a.file !== file));
    if (sel.settings) {
      for (const k of Object.keys(state)) if (!PROTECT.includes(k)) { if (k in DEFAULTS) state[k] = JSON.parse(JSON.stringify(DEFAULTS[k])); else delete state[k]; }
      state.notifications = [];
    }
    if (sel.home) {
      const keep = id => OS.apps.has(id);
      state.pages = [[...DEFAULTS.home, 'browser'], []]; state.dock = [...DEFAULTS.dock]; delete state.folders;
      state.widgets = [{ id: 'w-clock', type: 'clock', size: 'small', page: 0 }, { id: 'w-weather', type: 'weather', size: 'small', page: 0 }];
      for (const id of OS.apps.keys()) if (id.startsWith('host:') && !state.pages.flat().includes(id) && (state.hostApps || []).some(a => 'host:' + a.file === id)) state.pages[0].push(id);
    }
    if (sel.data) {
      for (const id of Object.keys(state.appData)) if (!id.startsWith('store:') || !state.installed[id.slice(6)]) delete state.appData[id];
      for (const id of Object.keys(state.perms)) if (!id.startsWith('store:')) delete state.perms[id];
      for (const k of LS.keys()) if (k.startsWith('a12html:') && !Object.keys(state.installed).some(n => k.startsWith(`a12html:${n}:`))) LS.del(k);
    }
    if (sel.files) {
      for (const n of FS.list(ROOT)) await FS.remove(n.path);
      for (const n of FS.list('/data/trash')) await FS.remove(n.path);
      state.trash = [];
      for (const d of ['DCIM/Camera', 'Pictures', 'Downloads', 'Documents', 'Music']) await FS.mkdir(`${ROOT}/${d}`);
    }
    if (sel.wifi) await forgetWifi();
    OS.flush();
    if (OS.snapshotNow) await Promise.race([OS.snapshotNow(), new Promise(r => setTimeout(r, 6000))]);   /* make the backup copy match, so a restart cannot bring the old data back */
  } catch (e) { console.error(e); }
  setTimeout(() => location.reload(), 600);
};

/* ---------- audio (all sound goes through the system volume) ---------- */
let actx = null, master = null;
OS.audio = {
  get() {
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      actx = new AC();
      master = actx.createGain();
      master.connect(actx.destination);
    }
    if (actx.state === 'suspended') actx.resume();
    master.gain.value = state.volume / 100;
    return { ctx: actx, out: master };
  },
  tone(freq, dur = .15, delay = 0, type = 'sine', level = .3) {
    const a = this.get();
    if (!a) return;
    const t = a.ctx.currentTime + delay, o = a.ctx.createOscillator(), g = a.ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + .01);
    g.gain.exponentialRampToValueAtTime(.001, t + dur);
    o.connect(g).connect(a.out);
    o.start(t); o.stop(t + dur + .02);
  }
};
OS.on('settings', k => { if (k === 'volume' && master) master.gain.value = state.volume / 100; });

/* ---------- host hardware (only exists when server.py runs with --system) ---------- */
OS.host = { system: false };
OS.host.call = async (path, body) => {
  const r = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Arnold': '1' }, body: JSON.stringify(body) } : undefined);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Request failed');
  return data;
};
if (location.protocol !== 'file:') fetch('/api/status').then(r => r.ok && r.json()).then(d => {
  if (!d) return;
  OS.host.updates = !!d.updates; OS.host.term = !!d.term;
  if (d.version) {   /* the release name comes from the VERSION file, the last number counts installed updates, the id changes with every update */
    const v = d.version, b = OS.build;
    b.version = (v.base || b.version.split('.').slice(0, 2).join('.')) + '.' + (v.build || 0);
    if (v.rev) b.number = 'ARNOLD.' + v.rev.toUpperCase();
    b.updatedAt = v.at ? v.at * 1000 : 0;
  }
  if (d.system) OS.host.system = true;
  OS.host.known = true;
  OS.emit('settings', 'host');
}).catch(() => {});

/* ---------- notifications ---------- */
OS.notify = ({ appId = 'settings', title, text = '' }) => {
  const n = { id: Date.now() + '-' + Math.random().toString(36).slice(2, 7), appId, title, text, time: Date.now() };
  state.notifications.unshift(n);
  state.notifications.length = Math.min(state.notifications.length, 30);
  OS.save();
  OS.emit('notifications');
  if (!state.dnd) { OS.emit('headsup', n); if (navigator.userActivation?.hasBeenActive !== false) { OS.audio.tone(880, .12); OS.audio.tone(1320, .18, .1); } }
};
OS.dismiss = id => {
  state.notifications = id ? state.notifications.filter(n => n.id !== id) : [];
  OS.save();
  OS.emit('notifications');
};
OS.online = () => state.wifi;

/* ---------- permissions ---------- */
OS.PERMS = { storage: 'access photos and files', camera: 'take pictures and record video', notifications: 'send you notifications', microphone: 'record audio' };
OS.perms = {
  has: (id, p) => state.perms[id]?.[p] === true,
  set(id, p, v) { (state.perms[id] = state.perms[id] || {})[p] = v; OS.save(); },
  async request(id, p) {
    if (this.has(id, p)) return true;
    const ok = await OS.ui.confirm(`Allow ${OS.apps.get(id)?.name || id} to ${OS.PERMS[p] || p}?`, '', 'Allow', 'Don’t allow');
    if (ok !== null) this.set(id, p, ok); /* a dismissed prompt is not remembered */
    return !!ok;
  }
};

/* ---------- app manager ---------- */
OS.apps = new Map();
OS.tasks = [];
OS.current = null;
const modules = {};
OS.registerSystemApp = def => OS.apps.set(def.id, Object.assign({ system: true, permissions: [] }, def));
/* Store apps call OS.registerApp(mountFunction) from their entry script. */
OS.registerApp = mount => { const name = document.currentScript?.dataset.app; if (name) modules[name] = mount; };

const isHtml = record => /\.html?$/i.test(record.config.entry || '');

/* Apps downloaded from GitHub live in the virtual file system. Build one page from them, inlining local scripts, styles and images. */
OS.vfsPage = async (dir, entry) => {
  const resolve = (base, ref) => {
    const out = (base + '/' + ref.split(/[?#]/)[0]).split('/').reduce((a, p) => { if (p === '..') a.pop(); else if (p && p !== '.') a.push(p); return a; }, []);
    return out.join('/');
  };
  const entryDir = entry.includes('/') ? entry.slice(0, entry.lastIndexOf('/')) : '';
  const read = rel => { const n = FS.stat(dir + '/' + rel); return n && n.type === 'file' ? n : null; };
  const dataUrl = n => n.data.startsWith('data:') ? n.data : 'data:' + (n.mime || 'application/octet-stream') + ';base64,' + btoa(unescape(encodeURIComponent(n.data)));
  const page = read(entry);
  if (!page) throw new Error('index.html is missing');
  return page.data.replace(/\b(src|href|poster)=(["'])([^"']+)\2/gi, (all, attr, q, ref) => {
    if (/^([a-z][a-z0-9+.-]*:|#|\/\/)/i.test(ref)) return all;
    const n = read(resolve(entryDir, ref));
    return n ? `${attr}=${q}${dataUrl(n)}${q}` : all;
  });
};

/* HTML apps run in an iframe. Like script apps they are trusted code. */
function htmlApp(name, record) {
  return ctx => {
    const frame = document.createElement('iframe');
    frame.title = name;
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-modals allow-pointer-lock');
    frame.style.cssText = 'flex:1;border:0;width:100%;height:100%;background:#fff';
    const send = type => frame.contentWindow?.postMessage({ type }, '*');
    frame.addEventListener('load', () => { if (ctx.isActive()) frame.focus(); });
    if (record.vfs) OS.vfsPage(record.vfs, record.config.entry || 'index.html').then(html => { frame.srcdoc = html; }).catch(e => { frame.srcdoc = '<p style="font:16px sans-serif;padding:20px">Could not open this app: ' + String(e.message).replace(/</g, '&lt;') + '</p>'; });
    else if (record.code) frame.srcdoc = record.code;
    else frame.src = `appstore/apps/${encodeURIComponent(name)}/${record.config.entry.split('/').map(encodeURIComponent).join('/')}`;
    ctx.root.append(frame);
    ctx.keepAwake(true);
    return {
      pause() { ctx.keepAwake(false); send('os-pause'); },
      resume() { ctx.keepAwake(true); send('os-resume'); frame.focus(); }
    };
  };
}

function loadScript(name, record) {
  if (isHtml(record)) return Promise.resolve(htmlApp(name, record));
  if (modules[name]) return Promise.resolve(modules[name]);
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.dataset.app = name;
    const done = () => { s.remove(); modules[name] ? resolve(modules[name]) : reject(new Error(`${name} did not register itself`)); };
    if (record.code) { s.textContent = record.code; document.body.append(s); done(); }
    else {
      s.src = `appstore/apps/${encodeURIComponent(name)}/${encodeURIComponent(record.config.entry || 'app.js')}`;
      s.onload = done;
      s.onerror = () => { s.remove(); reject(new Error('Could not load ' + name)); };
      document.body.append(s);
    }
  });
}

/* Used when the page is opened from disk (file://), where fetch() is blocked.
   App code and icons still load straight from each folder. */
const EMBEDDED = {
  'Star Defender': {
    config: { version: '1.2.0', category: 'Games', entry: 'app.js', permissions: ['notifications'] },
    description: 'A neon arcade shooter. Drag or use the arrow keys to steer; your ship fires automatically. Survive the waves, grab power-ups, beat the boss every fifth wave and climb your local high score table.'
  },
  'Pixel Studio': {
    config: { version: '1.1.0', category: 'Art & Design', entry: 'app.js', permissions: ['storage'] },
    description: 'A pixel art editor with pencil, eraser, fill, line, rectangle and eyedropper tools, mirror mode, undo and redo, and three canvas sizes. Export your artwork as a PNG to Pictures.'
  },
  'Synth Wave': {
    config: { version: '1.0.3', category: 'Music & Audio', entry: 'app.js', permissions: ['storage'] },
    description: 'A synthwave beat maker. Program a 16-step pattern across drums, bass and lead, watch the live visualizer, keep your own patterns and export loops as WAV files to Music.'
  },
  'Snake': {
    config: { version: '1.0.0', category: 'Games', entry: 'index.html', permissions: [] },
    description: 'The classic snake game, built as a plain HTML page. Swipe, tap the arrows or use the keyboard. Eat the food, grow, and do not bite yourself.'
  },
  '2048': {
    config: { version: '1.0.0', category: 'Games', entry: 'index.html', permissions: [] },
    description: 'Slide and merge tiles to reach 2048. Swipe or use the arrow keys.'
  },
  'Minesweeper': {
    config: { version: '1.0.0', category: 'Games', entry: 'index.html', permissions: [] },
    description: 'Clear the field without hitting a mine. Long-press or right-click to place a flag.'
  },
  'Block Drop': {
    config: { version: '1.0.0', category: 'Games', entry: 'index.html', permissions: [] },
    description: 'Stack falling blocks and clear lines. Use the buttons or the keyboard.'
  },
  'Chess': {
    config: { version: '1.0.0', category: 'Games', entry: 'index.html', permissions: [] },
    description: 'Play chess against the computer, with castling, en passant and promotion.'
  }
};

OS.store = {
  async discover() {
    const read = async url => { const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) throw new Error(url); return r.text(); };
    let list = [];
    try {
      if (location.protocol === 'file:') throw new Error('file');
      const manifest = JSON.parse(await read('appstore/manifest.json'));
      const results = await Promise.all(manifest.apps.map(async name => {
        const dir = `appstore/apps/${encodeURIComponent(name)}/`;
        try {
          /* a folder with only an index.html is a valid app too */
          let config;
          try { config = JSON.parse(await read(dir + 'config.json')); }
          catch (e) { await read(dir + 'index.html'); config = { version: '1.0', category: 'Web app', entry: 'index.html', permissions: [] }; }
          const description = await read(dir + 'description.txt').catch(() => 'No description provided.');
          return { name, config, description: description.trim() };
        } catch (e) { console.warn('Skipping store folder', name, e); return null; }
      }));
      list = results.filter(Boolean);
    } catch (e) {
      list = Object.entries(EMBEDDED).map(([name, v]) => Object.assign({ name }, v));
    }
    return list;
  },
  register(name) {
    const record = state.installed[name];
    OS.apps.set('store:' + name, {
      id: 'store:' + name, name: record.title || name, key: name, system: false, permissions: record.config.permissions || [], record,
      load: () => loadScript(name, record)
    });
  },
  async install(entry) {
    await loadScript(entry.name, entry);
    state.installed[entry.name] = { config: entry.config, description: entry.description, code: entry.code, icon: entry.icon, title: entry.title, vfs: entry.vfs, source: entry.source, sha: entry.sha };
    this.register(entry.name);
    OS.save();
    OS.emit('apps');
    OS.emit('addhome', 'store:' + entry.name);
    OS.notify({ appId: 'appstore', title: entry.name + ' installed', text: 'Tap to open the App Store' });
  },
  /* Sideload an app folder picked from the host device. */
  async fromFolder(files) {
    const inFolder = f => (f.webkitRelativePath || f.name).split('/').slice(f.webkitRelativePath ? 1 : 0).join('/');
    const byName = {};
    for (const f of files) byName[inFolder(f)] = f;
    let config;
    if (byName['config.json']) config = JSON.parse(await byName['config.json'].text());
    else if (byName['index.html']) config = { version: '1.0', category: 'Web app', permissions: [], entry: 'index.html' };
    else throw new Error('That folder has no config.json or index.html');
    config.entry = config.entry || (byName['app.js'] ? 'app.js' : 'index.html');
    const entry = byName[config.entry];
    if (!entry) throw new Error('Entry file not found: ' + config.entry);
    /* sideloaded apps live in browser storage, which is small */
    if (files.reduce((n, f) => n + f.size, 0) > 1500000) throw new Error('Folder is over 1.5 MB. Copy it into appstore/apps/ instead.');
    const name = FS.validName((files[0].webkitRelativePath || '').split('/')[0] || config.name);
    const dataUrl = f => new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(f); });
    let code = await entry.text();
    if (isHtml({ config })) {
      /* inline the page's local scripts, styles and images so it runs without the folder */
      const base = config.entry.includes('/') ? config.entry.slice(0, config.entry.lastIndexOf('/') + 1) : '';
      const urls = {};
      for (const [path, f] of Object.entries(byName)) if (path !== config.entry && path.startsWith(base)) urls[path.slice(base.length)] = await dataUrl(f);
      code = code.replace(/\b(src|href)=(["'])(?:\.\/)?([^"']+)\2/gi, (all, attr, q, path) => urls[path] ? `${attr}=${q}${urls[path]}${q}` : all);
    }
    const icon = byName['icon.png'] ? await dataUrl(byName['icon.png']) : undefined;
    delete modules[name];
    return { name, config, code, icon, description: byName['description.txt'] ? await byName['description.txt'].text() : 'Sideloaded app.' };
  },
  /* HTML apps may save with localStorage keys that start with "a12html:<folder name>:" */
  clearHtmlData(name) { LS.keys().filter(k => k.startsWith(`a12html:${name}:`)).forEach(LS.del); },
  uninstall(name) {
    /* callers sometimes pass the title shown on screen instead of the folder name the app is stored under */
    if (!state.installed[name]) name = Object.keys(state.installed).find(k => k === name || state.installed[k].title === name || 'store:' + k === name) || name;
    const id = 'store:' + name;
    OS.kill(id);
    this.clearHtmlData(name);
    if (state.installed[name]?.vfs) FS.remove(state.installed[name].vfs).catch(() => {});
    delete state.installed[name]; delete state.appData[id]; delete state.perms[id]; delete modules[name];
    state.pages = state.pages.map(p => p.filter(x => x !== id));
    state.dock = state.dock.filter(x => x !== id);
    state.notifications = state.notifications.filter(n => n.appId !== id);
    OS.apps.delete(id);
    OS.save();
    OS.emit('apps'); OS.emit('notifications');
  }
};

/* Apps on the host computer (.desktop files) that the user added to the home screen. */
OS.registerHostApp = rec => {
  OS.apps.set('host:' + rec.file, { id: 'host:' + rec.file, name: rec.name, system: true, host: true, permissions: [], glyph: rec.glyph, hue: rec.hue || 215,
    iconSrc: rec.iconName ? '/api/icon?name=' + encodeURIComponent(rec.iconName) : null, file: rec.file,
    mount: ctx => OS.hostAppMount(rec, ctx) });
};

function makeContext(task) {
  const id = task.id, cleanups = task.cleanups;
  const need = async p => { if (!(await OS.perms.request(id, p))) throw new Error('Permission denied: ' + p); };
  return {
    id, root: task.el, args: task.args,
    data: OS.appData(id),
    audio: () => OS.audio.get(),
    toast: msg => OS.ui.toast(msg),
    isActive: () => OS.current === id && !OS.ui.isBlocked(),
    keepAwake: on => { task.awake = !!on; },
    onCleanup: fn => cleanups.push(fn),
    listen(target, type, fn, opts) {
      const wrapped = e => { if (type.startsWith('key') && type !== 'keyup' && !this.isActive()) return; fn(e); };
      target.addEventListener(type, wrapped, opts);
      cleanups.push(() => target.removeEventListener(type, wrapped, opts));
    },
    async notify(title, text) { if (await OS.perms.request(id, 'notifications')) OS.notify({ appId: id, title, text }); },
    async saveFile(path, data, mime) { await need('storage'); return FS.write(FS.unique(path), data, mime); }
  };
}

OS.launch = async (id, args) => {
  const app = OS.apps.get(id);
  if (!app || OS.ui.isLocked()) return;
  OS.ui.closePanels();
  let task = OS.tasks.find(t => t.id === id);
  if (OS.current && OS.current !== id) OS.pauseCurrent();
  if (task) {
    OS.tasks.splice(OS.tasks.indexOf(task), 1);
    OS.tasks.push(task);
    OS.show(task);
    if (args) task.instance?.open?.(args);
    return;
  }
  const el = document.createElement('div');
  el.className = 'app-window';
  el.dataset.app = id;
  task = { id, el, args, cleanups: [], instance: null };
  OS.tasks.push(task);
  document.getElementById('windows').append(el);
  OS.show(task);
  try {
    const mount = app.system ? app.mount : await app.load();
    if (!OS.tasks.includes(task)) return;
    task.instance = mount(makeContext(task)) || {};
    if (OS.current !== id) task.instance.pause?.();
  } catch (e) {
    console.error(e);
    el.textContent = `${app.name} stopped: ${e.message}`;
    el.classList.add('empty');
  }
};
OS.show = task => {
  OS.tasks.forEach(t => { clearTimeout(t.ct); t.el.classList.remove('closing'); t.el.hidden = t !== task; });
  const was = OS.current;
  OS.current = task.id;
  if (was !== task.id) task.instance?.resume?.();
  OS.emit('window');
};
OS.pauseCurrent = () => {
  const t = OS.tasks.find(x => x.id === OS.current);
  t?.instance?.pause?.();
};
OS.home = () => {
  OS.pauseCurrent();
  const cur = OS.tasks.find(t => t.id === OS.current);
  OS.current = null;
  OS.tasks.forEach(t => {
    if (t === cur && !t.el.hidden) { t.el.classList.add('closing'); clearTimeout(t.ct); t.ct = setTimeout(() => { t.el.classList.remove('closing'); if (OS.current !== t.id) t.el.hidden = true; }, 230); }
    else t.el.hidden = true;
  });
  OS.emit('window');
};
OS.kill = id => {
  const t = OS.tasks.find(x => x.id === id);
  if (!t) return;
  try { t.instance?.destroy?.(); } catch (e) { console.error(e); }
  t.cleanups.forEach(fn => fn());
  t.el.remove();
  OS.tasks.splice(OS.tasks.indexOf(t), 1);
  if (OS.current === id) { OS.current = null; OS.emit('window'); }
};
