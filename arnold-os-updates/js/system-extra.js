/* system-extra.js - real hardware settings, GitHub store, OTA updates, real terminal, desktop apps, live weather */
'use strict';
(() => {
const { state, fs: FS, ui: UI } = OS;
const { h, icon, iconBtn, guard, toast } = UI;
const { bar, content, list, row, bytes } = OS.kit;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const REPO = 'SAMSOFToffical/arnold-os-apps';
const API = `https://api.github.com/repos/${REPO}/contents/`;
const RAW = `https://raw.githubusercontent.com/${REPO}/HEAD/`;
const UPDATES = 'arnold-os-updates';

/* ---------- keep the bottom bar pinned: the page itself must never scroll (on-screen keyboards try to) ---------- */
const pin = () => { for (const el of [document.scrollingElement, document.documentElement, document.body, document.getElementById('device')]) if (el && (el.scrollTop || el.scrollLeft)) { el.scrollTop = 0; el.scrollLeft = 0; } };
window.addEventListener('scroll', pin, true);
document.addEventListener('focusin', () => { pin(); setTimeout(pin, 120); setTimeout(pin, 400); });
if (window.visualViewport) { visualViewport.addEventListener('resize', pin); visualViewport.addEventListener('scroll', pin); }

/* ---------- real hardware settings (only when server.py runs with --system) ---------- */
const SYNC = ['wifi', 'bluetooth', 'airplane', 'volume', 'brightness'];
let applying = false, pushTimer = {}, pullTimer = 0;
async function pull() {
  if (!OS.host.system) return;
  try {
    const i = await OS.host.call('/api/sys/info');
    OS.host.info = i;
    applying = true;
    for (const k of SYNC) if (i[k] !== undefined && state[k] !== i[k]) state[k] = i[k];
    if (i.battery) { UI.battery.level = i.battery.level / 100; UI.battery.charging = /charging/i.test(i.battery.status) && !/dis/i.test(i.battery.status); UI.battery.real = true; }
    applying = false;
    OS.save(); OS.emit('settings', 'host-sync');
  } catch (e) { applying = false; }
}
const pullSoon = () => { clearTimeout(pullTimer); pullTimer = setTimeout(pull, 1500); };
async function hostSet(key, value) {
  try { await OS.host.call('/api/sys/set', { key, value }); }
  catch (e) { toast(`Could not change ${key}: ${e.message}`); }
  pullSoon();
}
OS.on('settings', k => {
  if (applying || !OS.host.system) return;
  if (SYNC.includes(k)) { clearTimeout(pushTimer[k]); pushTimer[k] = setTimeout(() => hostSet(k, state[k]), k === 'volume' || k === 'brightness' ? 250 : 0); }
  if (k === 'timeout') hostSet('screen_timeout', state.timeout);
});
/* kernel.js may learn about the host before this file loads, so also run once if it already knows */
const onHost = fn => { if (OS.host.known) setTimeout(fn, 0); else { const off = OS.on('settings', k => { if (k === 'host') { off(); fn(); } }); } };
onHost(() => { if (OS.host.system) { pull(); hostSet('screen_timeout', state.timeout); } });
setInterval(pull, 10000);
/* what the network is really doing, for the quick settings tile and Settings */
OS.netLabel = () => {
  if (state.airplane) return 'Airplane mode';
  const i = OS.host.info;
  if (OS.host.system && i) { if (!state.wifi) return i.ethernet ? 'Ethernet' : 'Off'; return i.ssid || (i.ethernet ? 'Ethernet' : 'Not connected'); }
  return state.wifi ? 'WebNet' : 'Off';
};

/* ---------- live weather (Open-Meteo, no account needed) ---------- */
const SKY = c => c === 0 ? 'Clear' : c <= 2 ? 'Partly cloudy' : c === 3 ? 'Cloudy' : c <= 48 ? 'Fog' : c <= 57 ? 'Drizzle' : c <= 67 ? 'Rain' : c <= 77 ? 'Snow' : c <= 82 ? 'Showers' : c <= 86 ? 'Snow showers' : 'Thunderstorm';
async function refreshWeather() {
  const p = state.weatherPlace;
  if (!p || !navigator.onLine) return;
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lon}&current=temperature_2m,weather_code`);
    const d = (await r.json()).current;
    if (typeof d?.temperature_2m !== 'number') return;
    OS.weatherNow = { c: d.temperature_2m, sky: SKY(d.weather_code), place: p.name, at: Date.now() };
    OS.emit('settings', 'weather');
  } catch (e) { /* stay on the last reading */ }
}
async function pickWeatherPlace() {
  const q = await UI.prompt('Weather location (city name)', state.weatherPlace?.name || '');
  if (!q) return;
  const r = await guard(async () => {
    const res = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=6&name=' + encodeURIComponent(q));
    return (await res.json()).results || [];
  });
  if (!r) return;
  if (!r.length) return toast('No place found');
  UI.menu('Choose a place', r.map(p => [[p.name, p.admin1, p.country].filter(Boolean).join(', '), 'globe', () => {
    OS.set('weatherPlace', { name: p.name, lat: p.latitude, lon: p.longitude }); OS.weatherNow = null; refreshWeather(); toast('Weather location set');
  }]));
}
onHost(() => setTimeout(refreshWeather, 1500));
setInterval(refreshWeather, 30 * 60000);

/* ---------- GitHub app store ---------- */
const CACHE = 'a12:ghstore';
const readCache = () => { try { return JSON.parse(localStorage.getItem(CACHE)) || null; } catch (e) { return null; } };
const safeName = n => typeof n === 'string' && /^[^\/\\\0.][^\/\\\0]{0,79}$/.test(n) && !/[<>:"|?*]/.test(n) && n !== UPDATES;
async function getJson(url) {
  const r = await fetch(url, { headers: { Accept: 'application/vnd.github+json' } });
  if (r.status === 403 || r.status === 429) throw new Error('GitHub is limiting requests. Try again in a while.');
  if (r.status === 404) throw new Error('The apps repository was not found.');
  if (!r.ok) throw new Error('GitHub answered ' + r.status);
  return r.json();
}
/* One request lists the whole repository (GitHub allows only 60 per hour per network), so it is shared and cached. */
let treeAt = 0, treeData = null;
async function repoTree(force) {
  if (!force && treeData && Date.now() - treeAt < 5 * 60000) return treeData;
  const r = await fetch(`https://api.github.com/repos/${REPO}/git/trees/HEAD?recursive=1`, { headers: { Accept: 'application/vnd.github+json' } });
  if (r.status === 403 || r.status === 429) {
    const reset = +r.headers.get('X-RateLimit-Reset');
    throw new Error('GitHub allows only 60 requests an hour per network and this one is used up. Try again' + (reset ? ' at ' + new Date(reset * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ' in a while') + '.');
  }
  if (r.status === 404) throw new Error('The apps repository was not found.');
  if (!r.ok) throw new Error('GitHub answered ' + r.status);
  treeData = await r.json(); treeAt = Date.now();
  if (treeData.truncated) throw new Error('The repository is too large to list.');
  return treeData;
}
OS.github = {
  /* Titles, descriptions and icons come from raw files, which are not rate limited. */
  async list(force) {
    const cached = readCache();
    if (!force && cached && Date.now() - cached.at < 10 * 60000) return { items: cached.items, error: null };
    try {
      const root = (await repoTree(force)).tree.filter(x => x.type === 'tree' && !x.path.includes('/')).map(x => ({ name: x.path, type: 'dir', sha: x.sha }));
      const dirs = root.filter(x => safeName(x.name));
      const items = (await Promise.all(dirs.map(async d => {
        const base = RAW + encodeURIComponent(d.name) + '/';
        const grab = async (file, json) => { try { const r = await fetch(base + file); return r.ok ? (json ? await r.json() : (await r.text()).trim()) : null; } catch (e) { return null; } };
        /* an app folder may describe itself with manifest.json, config.json and/or description.txt */
        const [man, conf, desc] = await Promise.all([grab('manifest.json', true), grab('config.json', true), grab('description.txt')]);
        const m = Object.assign({}, conf || {}, man || {});
        const entry = /^[\w .\-\/]+\.html?$/i.test(m.entry || '') && !String(m.entry).includes('..') ? m.entry : 'index.html';
        const iconFile = /^[\w .\-\/]+\.(png|jpe?g|svg|webp)$/i.test(m.icon || '') && !String(m.icon).includes('..') ? m.icon : 'icon.png';
        return {
          name: d.name, title: String(m.title || m.name || d.name).slice(0, 60), source: 'github', sha: d.sha,
          config: { version: String(m.version || '1.0'), category: String(m.category || 'Web app'), entry, permissions: Array.isArray(m.permissions) ? m.permissions.filter(p => p in OS.PERMS) : [], iconFile },
          description: String(m.description || desc || 'No description provided.').slice(0, 2000),
          icon: base + iconFile.split('/').map(encodeURIComponent).join('/')
        };
      })));
      try { localStorage.setItem(CACHE, JSON.stringify({ at: Date.now(), items })); } catch (e) { /* cache is optional */ }
      return { items, error: null };
    } catch (e) {
      return { items: cached ? cached.items : [], error: navigator.onLine === false || e instanceof TypeError ? 'Could not reach GitHub.' : e.message };
    }
  },
  async files(dir) {
    const prefix = dir + '/';
    return (await repoTree(false)).tree.filter(x => x.type === 'blob' && x.path.startsWith(prefix)).map(x => ({ path: x.path.slice(prefix.length), url: RAW + x.path.split('/').map(encodeURIComponent).join('/'), size: x.size || 0 }));
  },
  async install(entry, onProgress = () => {}) {
    if (!safeName(entry.name)) throw new Error('Unsupported app folder name');
    const files = await this.files(entry.name);
    const entryFile = entry.config.entry || 'index.html';
    if (!files.some(f => f.path === entryFile)) throw new Error('This app has no ' + entryFile);
    if (files.length > 300 || files.reduce((n, f) => n + f.size, 0) > 20e6) throw new Error('This app is too large (limit 20 MB)');
    const dir = '/data/apps/' + entry.name;
    const fresh = [];
    let done = 0;
    onProgress(0, files.length, 'Downloading…');
    for (const f of files) {
      if (f.path.split('/').some(p => p === '..' || p === '.' || p === '' || /[\\\0]/.test(p))) continue;
      const r = await fetch(f.url);
      if (!r.ok) throw new Error('Download failed: ' + f.path);
      const buf = await r.arrayBuffer();
      if (buf.byteLength > 10e6) throw new Error(f.path + ' is over 10 MB');
      const mime = mimeOf(f.path);
      let data;
      if (/^(text\/|application\/(json|javascript|xml)|image\/svg)/.test(mime)) data = new TextDecoder().decode(buf);
      else { let bin = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 8192) bin += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); data = `data:${mime};base64,${btoa(bin)}`; }
      fresh.push([f.path, data, mime]);
      onProgress(++done, files.length + 1, `Downloading ${done} of ${files.length}`);
    }
    /* everything downloaded: now replace the saved copy */
    onProgress(files.length, files.length + 1, 'Saving…');
    OS.kill('store:' + entry.name);
    await FS.remove(dir).catch(() => {});
    for (const [path, data, mime] of fresh) await FS.write(`${dir}/${path}`, data, mime);
    const iconFile = fresh.find(f => f[0] === (entry.config.iconFile || 'icon.png'));
    await OS.store.install({ name: entry.name, title: entry.title, config: entry.config, description: entry.description, vfs: dir, source: 'github', sha: entry.sha,
      icon: iconFile && iconFile[1].length < 200000 ? iconFile[1] : undefined });
    onProgress(1, 1, 'Done');
  }
};
function mimeOf(p) {
  const ext = (p.split('.').pop() || '').toLowerCase();
  return { html: 'text/html', htm: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', txt: 'text/plain', md: 'text/plain', svg: 'image/svg+xml',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', ico: 'image/x-icon', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', xml: 'application/xml', wasm: 'application/wasm' }[ext] || 'application/octet-stream';
}

/* ---------- OTA system updates ---------- */
const U = OS.updates = { status: 'idle', changes: [], error: '', at: 0 };
async function checkUpdates(silent) {
  if (!OS.host.updates) { U.status = 'unsupported'; OS.emit('settings', 'update'); return; }
  U.status = 'checking'; U.error = ''; OS.emit('settings', 'update');
  try {
    const d = await OS.host.call('/api/update/check' + (silent ? '' : '?force=1'));
    U.changes = d.changes; U.at = Date.now(); U.status = d.changes.length ? 'available' : 'current';
    const sig = d.changes.map(c => c.path).sort().join('|');
    if (d.changes.length && state.updateSeen !== sig) {
      state.updateSeen = sig; OS.save();
      OS.notify({ appId: 'settings', title: 'System update available', text: `${d.changes.length} file${d.changes.length === 1 ? '' : 's'} changed. Open Settings, then System update.` });
    }
  } catch (e) { U.status = 'error'; U.error = e.message; if (!silent) toast('Update check failed: ' + e.message); }
  OS.emit('settings', 'update');
}
async function installUpdate() {
  if (!(await UI.confirm('Install the system update?', `Downloads ${U.changes.length} file${U.changes.length === 1 ? '' : 's'} from ${REPO}/${UPDATES}, replaces the OS files (old ones are kept in .update-backup), runs update.py or update.sh if included, then restarts Arnold OS. Update scripts run with full access to this computer. Only install updates you trust.`, 'Install'))) return;
  U.status = 'installing'; OS.emit('settings', 'update');
  OS.flush();
  let reply = {};
  U.progress = null;
  const poll = setInterval(async () => { try { U.progress = await OS.host.call('/api/update/progress'); OS.emit('settings', 'update'); } catch (e) { /* server busy */ } }, 600);
  try {
    reply = await OS.host.call('/api/update/install', {});
    clearInterval(poll);
  } catch (e) { clearInterval(poll); U.status = 'error'; U.error = e.message; OS.emit('settings', 'update'); return toast('Update failed: ' + e.message); }
  U.status = 'restarting'; OS.emit('settings', 'update');
  if (reply.script) await UI.modal(close => h('div', { class: 'dialog' }, h('h3', {}, 'Update finished'), h('pre', { style: 'max-height:260px;overflow:auto;white-space:pre-wrap;font:11px/1.4 ui-monospace,monospace;user-select:text' }, reply.script), h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => close(true) }, 'OK'))));
  if (/REBOOT_RECOMMENDED/.test(reply.script || '') && await UI.confirm('Restart the computer?', 'The update is installed. Saving your data finishes after one restart.', 'Restart')) {
    OS.flush(); await OS.host.call('/api/power', { action: 'reboot' }).catch(() => {}); return;
  }
  await sleep(1800);
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch('/api/status', { cache: 'no-store' }); if (r.ok) break; } catch (e) { /* still restarting */ }
    await sleep(800);
  }
  if ('caches' in window) { try { for (const k of await caches.keys()) await caches.delete(k); } catch (e) { /* ignore */ } }
  location.reload();
}
onHost(() => { if (OS.host.updates) setTimeout(() => checkUpdates(true), 4000); });
setInterval(() => { if (OS.host.updates && U.status !== 'installing' && U.status !== 'restarting') checkUpdates(true); }, 6 * 3600e3);

/* ---------- apps from this computer (.desktop files) on the home screen ---------- */
const GLYPHS = ['gear', 'folder', 'image', 'camera', 'calc', 'clock', 'note', 'bag', 'globe', 'house', 'palette', 'display', 'apps', 'vol', 'edit', 'info'];
function addHostApp(rec) {
  state.hostApps = (state.hostApps || []).filter(a => a.file !== rec.file).concat(rec);
  OS.save(); OS.registerHostApp(rec); OS.emit('apps'); OS.emit('addhome', 'host:' + rec.file);
}
function removeHostApp(file) {
  const id = 'host:' + file;
  OS.kill(id);
  state.hostApps = (state.hostApps || []).filter(a => a.file !== file);
  state.pages = state.pages.map(p => p.filter(x => x !== id)); state.dock = state.dock.filter(x => x !== id);
  OS.apps.delete(id); OS.save(); OS.emit('apps');
}
async function chooseHostApp(app) {
  let pick = app.icon ? 'own' : GLYPHS[0], nameInput;
  const result = await UI.modal(close => {
    const chips = h('div', { class: 'chips', style: 'margin:8px 0;max-height:150px;overflow:auto' });
    const paint = () => chips.replaceChildren(
      ...(app.icon ? [h('button', { type: 'button', class: 'chip' + (pick === 'own' ? ' on' : ''), 'aria-label': 'App icon', onclick: () => { pick = 'own'; paint(); } }, h('img', { src: '/api/icon?name=' + encodeURIComponent(app.icon), alt: '', style: 'width:24px;height:24px', onerror: e => e.target.replaceWith('Own') }))] : []),
      ...GLYPHS.map(g => h('button', { type: 'button', class: 'chip' + (pick === g ? ' on' : ''), 'aria-label': 'Icon ' + g, onclick: () => { pick = g; paint(); } }, icon(g))));
    paint();
    nameInput = h('input', { class: 'field', value: app.name, 'aria-label': 'Name on the home screen', maxlength: 30 });
    return h('form', { class: 'dialog', style: 'padding:0', onsubmit: e => { e.preventDefault(); close({ name: nameInput.value.trim() || app.name }); } },
      h('h3', {}, 'Add to home screen'), nameInput, h('p', { class: 'muted', style: 'margin:8px 0 0' }, 'Choose an icon'), chips,
      h('div', { class: 'actions' }, h('button', { class: 'btn text', type: 'button', onclick: () => close() }, 'Cancel'), h('button', { class: 'btn' }, 'Add')));
  });
  if (!result) return false;
  const hue = (GLYPHS.indexOf(pick) * 37 + 20) % 360;
  addHostApp(pick === 'own' ? { file: app.file, name: result.name, iconName: app.icon } : { file: app.file, name: result.name, glyph: pick, hue });
  toast(result.name + ' added to the home screen');
  return true;
}
OS.hostAppMount = (rec, ctx) => {
  const status = h('p', { class: 'muted', style: 'text-align:center;padding:0 20px' }, 'Opening…');
  const launch = async () => {
    status.textContent = 'Opening…';
    try { await OS.host.call('/api/launch', { file: rec.file }); status.textContent = 'Opened in its own window on this computer. Close that window to come back here.'; }
    catch (e) { status.textContent = 'Could not open it: ' + e.message; }
  };
  const big = UI.appArt('host:' + rec.file); big.style.cssText = 'width:84px;height:84px;margin:30px auto 10px';
  ctx.root.append(bar(rec.name), content(big, h('div', { class: 'center' }, h('b', {}, rec.name)), status,
    h('div', { class: 'center' }, h('button', { class: 'btn', onclick: launch }, 'Open again'), h('button', { class: 'btn tonal', onclick: () => UI.goHome() }, 'Home'))));
  launch();
  return {};
};
OS.ext = {
  removeHostApp,
  /* ----- Settings pieces ----- */
  mainRows(env) {
    const rows = [];
    rows.push(row('down', 'System update', U.status === 'available' ? `Update available (${U.changes.length} file${U.changes.length === 1 ? '' : 's'})` : U.status === 'current' ? 'Up to date' : 'Check for updates', () => env.go('update')));
    const P = OS.persist;
    rows.push(row('storage', 'Saving your data', !P ? 'Check that everything is kept after shutdown' : P.persistent ? 'On: apps, settings and updates are kept' : 'NOT saved: tap to fix', () => env.go('saving')));
    rows.push(row('edit', 'Keyboard shortcuts', 'Volume, brightness, apps and more', () => env.go('keys')));
    rows.push(row('globe', 'Weather location', state.weatherPlace ? state.weatherPlace.name : 'Using a sample forecast until you set one', () => pickWeatherPlace()));
    if (OS.host.system) rows.push(row('apps', 'Add app to home screen', `${(state.hostApps || []).length} added from this computer`, () => env.go('hostapps')));
    return rows;
  },
  wifiFailed(ssid, message) {
    UI.modal(close => {
      const pre = h('pre', { style: 'max-height:200px;overflow:auto;white-space:pre-wrap;font:11px/1.35 ui-monospace,monospace;user-select:text;margin:8px 0' }, 'Collecting details…');
      OS.host.call('/api/wifi/diag').then(d => { pre.textContent = d.text; }).catch(() => { pre.textContent = '(no details available)'; });
      return h('div', { class: 'dialog' }, h('h3', {}, 'Could not connect to ' + ssid),
        h('p', {}, message), h('p', { class: 'muted' }, 'Check the password (it is case sensitive) and move closer to the router. Arnold OS already retried with other security settings. Details for troubleshooting:'), pre,
        h('div', { class: 'actions' }, h('button', { class: 'btn text', onclick: () => close() }, 'Close')));
    });
  },
  network(env) {
    const i = OS.host.info || {};
    const tools = OS.host.system ? env.list(
      row('info', 'Network diagnostics', 'Shows why a connection fails', async () => { const d = await guard(() => OS.host.call('/api/wifi/diag')); if (d) UI.modal(close => h('div', { class: 'dialog' }, h('h3', {}, 'Network diagnostics'), h('pre', { style: 'max-height:300px;overflow:auto;white-space:pre-wrap;font:11px/1.35 ui-monospace,monospace;user-select:text' }, d.text), h('div', { class: 'actions' }, h('button', { class: 'btn text', onclick: () => close() }, 'Close')))); }),
      row('trash', 'Forget a saved network', 'Fixes a network that will not reconnect', async () => {
        const d = await guard(() => OS.host.call('/api/wifi/saved'));
        if (!d) return;
        if (!d.names.length) return toast('No saved networks');
        UI.menu('Forget which network?', d.names.map(n => [n, 'trash', async () => { await guard(() => OS.host.call('/api/wifi', { ssid: n, action: 'forget' })); toast('Forgot ' + n); }]));
      })) : null;
    return OS.host.system ? [env.list(row('info', 'IP address', (i.ip || []).join(', ') || 'Not connected')), tools] : h('p', { class: 'muted', style: 'margin:0 6px' }, 'These switches are a simulation in the browser. On the Arnold OS USB they control the real Wi-Fi, Bluetooth and airplane mode.');
  },
  display(env) {
    const i = OS.host.info || {};
    if (!OS.host.system) return h('p', { class: 'muted', style: 'margin:0 6px' }, 'Brightness and timeout are simulated in the browser. On the Arnold OS USB they control the real screen.');
    return [i.screen ? [h('h2', {}, 'Resolution'), h('div', { class: 'item chips' }, i.screen.modes.slice(0, 12).map(m => h('button', { class: 'chip' + (m === i.screen.current ? ' on' : ''), onclick: async () => { await hostSet('resolution', m); await pull(); env.render(); } }, m)))] : null,
      h('p', { class: 'muted', style: 'margin:6px' }, 'Brightness changes the real backlight. Screen timeout also turns the real display off.')];
  },
  system(env) {
    const i = OS.host.info || {}, a = i.about;
    if (!OS.host.system || !a) return null;
    return [h('h2', {}, 'This computer'), env.list(
      row('info', 'Operating system', a.os || 'Linux'), row('info', 'Kernel', `${a.kernel} (${a.machine})`), row('info', 'Processor', a.cpu || 'Unknown'),
      row('info', 'Memory', `${bytes(a.ram_total - a.ram_free)} used of ${bytes(a.ram_total)}`),
      row('storage', 'Disk', `${bytes(a.disk_total - a.disk_free)} used of ${bytes(a.disk_total)}`), row('info', 'Uptime', Math.floor(a.uptime / 3600) + ' h ' + Math.floor(a.uptime % 3600 / 60) + ' min'),
      row('info', 'Hostname', a.host)),
    h('h2', {}, 'Language & time'), env.list(
      row('clock', 'Time zone', i.timezone || 'Unknown', async () => {
        const zones = (await guard(() => OS.host.call('/api/sys/timezones')))?.zones || [];
        const z = await UI.prompt('Time zone (for example Europe/London)', i.timezone || '');
        if (!z) return;
        if (!zones.includes(z)) return toast('Unknown time zone. Use the form Region/City.');
        await hostSet('timezone', z); await pull(); env.render();
      }),
      row('edit', 'Keyboard layout', i.keyboard || 'Unknown', async () => {
        const k = await UI.prompt('Layout code (us, gb, de, fr, es, it, pt, ru…)', i.keyboard || 'us');
        if (!k) return;
        await hostSet('keyboard', k.trim().toLowerCase()); await pull(); env.render();
      }))];
  },
  page(name, env) {
    if (name === 'update') {
      const busy = ['checking', 'installing', 'restarting'].includes(U.status);
      const msg = { unsupported: 'Updates need Arnold OS to be started with server.py (or from the USB).', idle: 'Not checked yet.', checking: 'Checking GitHub…', current: 'Your system is up to date.',
        available: `${U.changes.length} file${U.changes.length === 1 ? '' : 's'} can be installed.`, installing: 'Installing the update…', restarting: 'Restarting Arnold OS…', error: 'Could not check: ' + U.error }[U.status];
      return ['System update', [h('div', { class: 'huge' }, U.status === 'available' ? 'Update available' : U.status === 'current' ? 'Up to date' : 'System update'),
        h('p', { class: 'muted', style: 'padding:0 6px 10px' }, msg, U.at ? ` Last checked ${new Date(U.at).toLocaleTimeString()}.` : ''),
        busy ? h('div', { class: 'progwrap' }, h('div', { class: 'progress' + (U.status === 'installing' && U.progress && U.progress.total ? '' : ' indeterminate'), role: 'progressbar' }, h('i', { style: U.status === 'installing' && U.progress && U.progress.total ? `width:${Math.round(100 * U.progress.done / U.progress.total)}%` : '' })),
          h('small', {}, U.status === 'installing' ? (U.progress && U.progress.stage ? U.progress.stage + (U.progress.total ? ` ${U.progress.done} of ${U.progress.total}` : '') : 'Starting…') : U.status === 'restarting' ? 'Restarting Arnold OS…' : 'Checking GitHub…')) : null,
        h('div', { class: 'center' }, h('button', { class: 'btn' + (U.status === 'available' ? ' tonal' : ''), disabled: busy || U.status === 'unsupported', onclick: () => checkUpdates(false) }, 'Check for updates'),
          U.status === 'available' ? h('button', { class: 'btn', disabled: busy, onclick: installUpdate }, 'Install update') : null),
        U.changes.length ? h('h2', {}, 'Files') : null,
        U.changes.length ? list(U.changes.map(c => row(c.status === 'new' ? 'plus' : c.status === 'script' ? 'gear' : 'edit', c.path, c.status === 'script' ? 'Update script, runs after install' : c.status === 'new' ? 'New file' : 'Changed file'))) : null,
        h('p', { class: 'muted', style: 'padding:10px 6px' }, `Source: github.com/${REPO}/${UPDATES}. The system is also checked at start-up.`)]];
    }
    if (name === 'keys') return keysPage(env);
    if (name === 'saving') return savingPage(env);
    if (name === 'hostapps') {
      if (!env.apps && !env.loading) {
        env.loading = true;
        OS.host.call('/api/desktop-apps').then(d => { env.apps = d.apps.filter(a => !a.terminal); }).catch(e => { env.apps = []; toast(e.message); }).finally(() => { env.loading = false; env.render(); });
      }
      const mine = state.hostApps || [];
      return ['Add app to home screen', [
        h('p', { class: 'muted', style: 'padding:0 6px 10px' }, 'Apps you install in the terminal (for example with apt) show up here. Pick one, choose an icon, and it becomes an app on your home screen.'),
        mine.length ? h('h2', {}, 'On your home screen') : null,
        mine.length ? list(mine.map(a => row(UI.appArt('host:' + a.file), a.name, 'Tap to remove', async () => { if (await UI.confirm(`Remove ${a.name} from the home screen?`, 'The program stays installed.', 'Remove')) { removeHostApp(a.file); env.render(); } }))) : null,
        h('h2', {}, 'Installed on this computer'),
        !env.apps ? h('p', { class: 'muted', style: 'padding:0 6px' }, 'Looking…') : env.apps.length ? list(env.apps.map(a => row(
          h('div', { class: 'art', style: 'width:40px;height:40px' }, h('img', { src: '/api/icon?name=' + encodeURIComponent(a.icon), alt: '', style: 'width:100%;height:100%;object-fit:contain', onerror: e => e.target.replaceWith(icon('apps')) })),
          a.name, mine.some(m => m.file === a.file) ? 'Already added' : a.file, async () => { if (await chooseHostApp(a)) env.render(); }))) : h('p', { class: 'muted', style: 'padding:0 6px' }, 'No graphical apps found yet.')]];
    }
    return null;
  }
};

/* ---------- a second copy of all your data on the server (survives a wiped browser profile or a changed port) ---------- */
const SNAP = OS.snapshot = { at: 0, ok: null, size: 0, checked: false };
let lastFp = '', snapBusy = false;
function fingerprint() {
  const st = JSON.stringify(state); let hv = 5381;
  for (let i = 0; i < st.length; i++) hv = ((hv << 5) + hv + st.charCodeAt(i)) | 0;
  return hv + ':' + st.length + ':' + Object.values(FS.usage()).reduce((a, b) => a + b, 0);
}
async function saveSnapshot(force) {
  if (OS.resetting || !OS.host.updates || snapBusy || !SNAP.checked) return false;
  const fp = fingerprint();
  if (!force && fp === lastFp) return false;
  snapBusy = true;
  try {
    OS.flush();
    let text = OS.backup();
    if (text.length > 150e6) { const b = JSON.parse(text); b.files = []; text = JSON.stringify(b); }   /* too big: keep settings and apps only */
    const r = await fetch('/api/snapshot', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Arnold': '1' }, body: text });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    lastFp = fp; SNAP.at = Date.now(); SNAP.ok = d.saved > 0; SNAP.size = d.size;
    return SNAP.ok;
  } catch (e) { SNAP.ok = false; return false; }
  finally { snapBusy = false; }
}
OS.snapshotNow = () => saveSnapshot(true);
OS.removeHostApp = file => removeHostApp(file);
OS.beforePower = () => Promise.race([(async () => { OS.flush(); await saveSnapshot(true); })(), sleep(8000)]);
onHost(async () => {
  if (!OS.host.updates) return;
  try {
    const r = await fetch('/api/snapshot', { cache: 'no-store' });
    const d = r.ok ? await r.json() : null;
    if (d && d.format === 'a12-backup' && (OS.fresh || (d.rev || 0) > (+localStorage.getItem('a12:rev') || 0))) {   /* the saved copy is newer than this browser's data */
      toast('Restoring your saved data…');
      await OS.restoreBackup(OS.parseBackup(JSON.stringify(d)));   /* reloads the page */
      return;
    }
  } catch (e) { return; }   /* could not check: do not overwrite anything */
  SNAP.checked = true;
  const flush0 = OS.flush; let snapTimer = 0;
  OS.flush = () => { flush0(); clearTimeout(snapTimer); snapTimer = setTimeout(() => saveSnapshot(false), 3000); };   /* back up soon after every change */
  setTimeout(() => saveSnapshot(true), 5000);
  setInterval(() => saveSnapshot(false), 20000);
  setInterval(() => { OS.flush(); saveSnapshot(true); }, 3 * 60000);   /* full autosave every 3 minutes (also runs at shutdown) */
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveSnapshot(false); });
  loadPersist().then(st => {
    if (st && st.live && !st.persistent && OS.host.system) OS.notify({ appId: 'settings', title: 'Your data is not being saved', text: 'Open Settings, then Saving your data, and tap Set up saving. Without it, everything is lost when you shut down.' });
  });
});

/* ---------- is data kept across restarts? ---------- */
async function loadPersist() {
  try { OS.persist = await OS.host.call('/api/persist/status'); } catch (e) { OS.persist = null; }
  OS.emit('settings', 'persist');
  return OS.persist;
}
async function setupSaving() {
  toast('Setting up saving. This can take a minute…');
  try { const r = await OS.host.call('/api/persist/setup', {}); toast(r.message); }
  catch (e) { UI.modal(close => h('div', { class: 'dialog' }, h('h3', {}, 'Could not set up saving'), h('p', {}, e.message), h('div', { class: 'actions' }, h('button', { class: 'btn text', onclick: () => close() }, 'Close')))); }
  await loadPersist();
}
async function restartNow() {
  if (!(await UI.confirm('Restart the computer?', 'Your data is saved first.', 'Restart'))) return;
  await OS.beforePower();
  OS.host.call('/api/power', { action: 'reboot' }).catch(e => toast(e.message));
}

/* ---------- keyboard shortcuts ---------- */
const step = (key, d, lo, hi) => OS.set(key, Math.max(lo, Math.min(hi, (state[key] ?? 50) + d)));
let hudEl, hudTimer = 0;
function hud(label, fraction) {
  if (!hudEl) { hudEl = h('div', { class: 'hud', hidden: true, role: 'status' }); document.body.append(hudEl); }
  hudEl.replaceChildren(h('span', {}, label), fraction == null ? null : h('div', { class: 'progress' }, h('i', { style: `width:${Math.round(fraction * 100)}%` })));
  hudEl.hidden = false; clearTimeout(hudTimer); hudTimer = setTimeout(() => { hudEl.hidden = true; }, 1300);
}
const ACTIONS = [
  ['volUp', 'Volume up', 'Alt+=', () => { step('volume', 5, 0, 100); hud('Volume ' + state.volume + '%', state.volume / 100); }],
  ['volDown', 'Volume down', 'Alt+-', () => { step('volume', -5, 0, 100); hud('Volume ' + state.volume + '%', state.volume / 100); }],
  ['mute', 'Mute / unmute', 'Alt+M', () => { if (state.volume) { state.prevVolume = state.volume; OS.set('volume', 0); hud('Muted', 0); } else { OS.set('volume', state.prevVolume || 50); hud('Volume ' + state.volume + '%', state.volume / 100); } }],
  ['briUp', 'Brightness up', 'Alt+.', () => { step('brightness', 10, 10, 100); hud('Brightness ' + state.brightness + '%', state.brightness / 100); }],
  ['briDown', 'Brightness down', 'Alt+,', () => { step('brightness', -10, 10, 100); hud('Brightness ' + state.brightness + '%', state.brightness / 100); }],
  ['home', 'Home', 'Alt+H', () => UI.goHome()],
  ['back', 'Back', 'Alt+B', () => UI.goBack()],
  ['recents', 'Recent apps', 'Alt+R', () => UI.openRecents()],
  ['shade', 'Quick settings and notifications', 'Alt+Q', () => UI.openShade()],
  ['drawer', 'All apps and search', 'Alt+A', () => UI.openDrawer()],
  ['lock', 'Lock the screen', 'Alt+L', () => UI.lock && UI.lock()],
  ['settings', 'Open Settings', 'Alt+S', () => OS.launch('settings')],
  ['terminal', 'Open Terminal', 'Alt+T', () => OS.launch('terminal')],
  ['browser', 'Open Browser', 'Alt+W', () => OS.launch('browser')],
  ['files', 'Open Files', 'Alt+F', () => OS.launch('files')],
  ['wifi', 'Wi-Fi on / off', 'Alt+I', () => { OS.set('wifi', !state.wifi); hud('Wi-Fi ' + (state.wifi ? 'on' : 'off')); }],
  ['plane', 'Airplane mode', 'Alt+P', () => { UI.setAirplane(!state.airplane); hud('Airplane mode ' + (state.airplane ? 'on' : 'off')); }],
  ['bt', 'Bluetooth on / off', 'Alt+U', () => { OS.set('bluetooth', !state.bluetooth); hud('Bluetooth ' + (state.bluetooth ? 'on' : 'off')); }],
  ['dark', 'Dark theme', 'Alt+D', () => { OS.set('dark', !state.dark); hud('Dark theme ' + (state.dark ? 'on' : 'off')); }]
];
const MEDIA = { AudioVolumeUp: 'volUp', AudioVolumeDown: 'volDown', AudioVolumeMute: 'mute', BrightnessUp: 'briUp', BrightnessDown: 'briDown' };
const keyName = e => {
  const c = e.code || '';
  if (/^Key[A-Z]$/.test(c)) return c.slice(3);
  if (/^Digit\d$/.test(c)) return c.slice(5);
  if (/^F\d{1,2}$/.test(c)) return c;
  const map = { Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Backquote: '`', Space: 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Enter: 'Enter', Tab: 'Tab', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown', Delete: 'Delete', Insert: 'Insert' };
  return map[c] || (e.key && e.key.length === 1 ? e.key.toUpperCase() : e.key);
};
const combo = e => {
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return '';
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta', keyName(e)].filter(Boolean).join('+');
};
const bindingOf = id => (state.keys && id in state.keys ? state.keys[id] : (ACTIONS.find(a => a[0] === id) || [])[2]) || '';
let capturing = false;
window.addEventListener('keydown', e => {
  if (capturing) return;
  const media = MEDIA[e.key];
  const c = media ? '' : combo(e);
  const action = media ? ACTIONS.find(a => a[0] === media) : (c && ACTIONS.find(a => bindingOf(a[0]) === c));
  if (!action) return;
  const t = e.target;
  const typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
  if (!media && typing && !/Ctrl|Alt|Meta/.test(c) && !/^F\d/.test(c)) return;   /* plain keys never steal typing */
  const locked = UI.isLocked && UI.isLocked();
  if (locked && !['volUp', 'volDown', 'mute', 'briUp', 'briDown'].includes(action[0])) return;
  e.preventDefault(); e.stopPropagation();
  action[3]();
}, true);
function keysPage(env) {
  const kbd = id => h('kbd', {}, bindingOf(id) || 'None');
  return ['Keyboard shortcuts', [
    h('p', { class: 'muted', style: 'padding:0 6px 10px' }, 'Tap a shortcut to change it. The keyboard’s own volume and brightness keys also work when the computer sends them.'),
    list(ACTIONS.map(a => row('edit', a[1], null, () => rebind(a, env), h('span', { class: 'keyrow', style: 'padding-right:6px' }, kbd(a[0]))))),
    h('div', { class: 'center', style: 'padding:14px' }, h('button', { class: 'btn tonal', onclick: () => { delete state.keys; OS.save(); env.render(); toast('Shortcuts reset'); } }, 'Reset to defaults'))]];
}
async function rebind(a, env) {
  capturing = true;
  let onKey;
  const got = await UI.modal(close => {
    onKey = e => {
      e.preventDefault(); e.stopPropagation();
      if (e.key === 'Escape') return close(null);
      const c = combo(e);
      if (!c) return;
      if (!/Ctrl|Alt|Meta/.test(c) && !/^F\d/.test(c)) return toast('Include Ctrl, Alt or Meta so typing still works');
      close(c);
    };
    window.addEventListener('keydown', onKey, true);
    return h('div', { class: 'dialog' }, h('h3', {}, a[1]), h('p', {}, 'Press the new keys now…'), h('p', { class: 'muted' }, 'Esc cancels.'),
      h('div', { class: 'actions' }, h('button', { class: 'btn text', onclick: () => close(null) }, 'Cancel')));
  });
  capturing = false; window.removeEventListener('keydown', onKey, true);
  if (!got) return;
  state.keys = state.keys || {};
  for (const o of ACTIONS) if (o[0] !== a[0] && bindingOf(o[0]) === got) state.keys[o[0]] = '';   /* one shortcut, one action */
  state.keys[a[0]] = got; OS.save(); env.render(); toast(a[1] + ': ' + got);
}
function savingPage(env) {
  if (!env.persistAsked) { env.persistAsked = true; loadPersist().then(() => env.render()); }
  const P = OS.persist;
  const when = t => new Date(t * 1000).toLocaleString();
  const how = { full: 'Full persistence on the USB stick', partition: 'A data partition on the USB stick', image: 'A data file on the USB stick', none: '' };
  const good = P && P.persistent;
  return ['Saving your data', [
    h('div', { class: 'huge' }, !P ? 'Checking…' : good ? 'Your data is saved' : 'Your data is NOT saved'),
    h('p', { class: 'muted', style: 'padding:0 6px 10px' }, !P ? '' : good
      ? (P.live ? `${how[P.how] || 'Storage'} keeps your apps, wallpaper, settings, system updates and Wi-Fi passwords across restarts.` : 'This runs from an installed folder, so the browser keeps your data. A backup copy is also kept.')
      : 'This USB stick is running from memory, so apps, settings and updates are lost when you shut down. Tap “Set up saving”, then restart once.'),
    h('div', { class: 'center' },
      P && P.live && !good ? h('button', { class: 'btn', onclick: async () => { await setupSaving(); env.render(); } }, P.created ? 'Finish setup' : 'Set up saving') : null,
      P && P.live && !good && P.option === false ? h('p', { class: 'muted' }, 'This ISO was built without the saving boot option. Build and flash the newest ISO.') : null,
      P && P.live && P.created && !good ? h('button', { class: 'btn tonal', onclick: restartNow }, 'Restart now') : null,
      h('button', { class: 'btn tonal', onclick: async () => { const ok = await saveSnapshot(true); toast(ok ? 'Backup copy saved' : 'Could not save a backup copy'); loadPersist().then(() => env.render()); } }, 'Save a backup copy now')),
    h('h2', {}, 'Backup copy'),
    list(row('info', P && P.snapshot ? 'Saved ' + when(P.snapshot.at) : 'No backup copy yet', P && P.snapshot ? bytes(P.snapshot.size) + ' · ' + P.snapshot.path : 'A copy of your apps and settings is kept next to the OS and restored if the browser loses them.')),
    P && P.log ? h('h2', {}, 'Details') : null,
    P && P.log ? h('pre', { style: 'white-space:pre-wrap;font:11px/1.4 ui-monospace,monospace;padding:6px;user-select:text' }, P.log) : null]];
}

/* ---------- Terminal: real bash on this computer when running on the USB, the virtual one otherwise ---------- */
function realTerminal(ctx) {
  const lines = [''], cur = { r: 0, c: 0 };
  let id = null, pos = 0, alive = true, queued = false, past = [], at = 0, secret = false;
  const pre = h('pre', { class: 'term', style: 'margin:0;flex:1;overflow:auto;white-space:pre-wrap;word-break:break-all;padding:8px;font:12px/1.35 ui-monospace,Consolas,monospace;user-select:text;-webkit-user-select:text' });
  const input = h('input', { class: 'field', style: 'flex:1;margin:0;font-family:ui-monospace,Consolas,monospace', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: false, 'aria-label': 'Command' });
  const lock = h('button', { type: 'button', class: 'chip', 'aria-label': 'Hide what I type (for passwords)', onclick: () => { secret = !secret; input.type = secret ? 'password' : 'text'; lock.classList.toggle('on', secret); input.focus(); } }, icon('lock'));
  const send = async text => { try { await OS.host.call('/api/term/write', { id, data: text }); } catch (e) { feed('\n[' + e.message + ']\n'); } };
  function csi(seq, fin) {
    const n = parseInt(seq, 10);
    const line = () => lines[cur.r];
    if (fin === 'K') { const m = n || 0; lines[cur.r] = m === 0 ? line().slice(0, cur.c) : m === 1 ? ' '.repeat(cur.c) + line().slice(cur.c) : ''; }
    else if (fin === 'J' && (n === 2 || n === 3)) { lines.length = 1; lines[0] = ''; cur.r = cur.c = 0; }
    else if (fin === 'H' || fin === 'f') { const [r, c] = seq.split(';').map(x => parseInt(x, 10) || 1); cur.r = Math.min(lines.length - 1, r - 1); cur.c = c - 1; }
    else if (fin === 'C') cur.c += n || 1;
    else if (fin === 'D') cur.c = Math.max(0, cur.c - (n || 1));
    else if (fin === 'G') cur.c = Math.max(0, (n || 1) - 1);
    else if (fin === 'A') cur.r = Math.max(0, cur.r - (n || 1));
    else if (fin === 'P') { lines[cur.r] = line().slice(0, cur.c) + line().slice(cur.c + (n || 1)); }
  }
  function feed(text) {
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '\x1b') {
        if (text[i + 1] === '[') { let j = i + 2; while (j < text.length && !/[@-~]/.test(text[j])) j++; csi(text.slice(i + 2, j), text[j]); i = j; }
        else if (text[i + 1] === ']') { let j = i + 2; while (j < text.length && text[j] !== '\x07' && !(text[j] === '\x1b' && text[j + 1] === '\\')) j++; i = text[j] === '\x1b' ? j + 1 : j; }
        else i++;
      } else if (ch === '\r') cur.c = 0;
      else if (ch === '\n') { cur.r++; cur.c = 0; if (cur.r >= lines.length) lines.push(''); }
      else if (ch === '\b') cur.c = Math.max(0, cur.c - 1);
      else if (ch === '\t') { const to = (cur.c + 8) & ~7; while (cur.c < to) put(' '); }
      else if (ch >= ' ') put(ch);
    }
    if (lines.length > 3000) { const cut = lines.length - 2500; lines.splice(0, cut); cur.r = Math.max(0, cur.r - cut); }
    if (!queued) { queued = true; requestAnimationFrame(paint); }
  }
  function put(ch) {
    let l = lines[cur.r];
    if (l.length < cur.c) l += ' '.repeat(cur.c - l.length);
    lines[cur.r] = l.slice(0, cur.c) + ch + l.slice(cur.c + 1);
    cur.c++;
  }
  function paint() {
    queued = false;
    const stick = pre.scrollHeight - pre.scrollTop - pre.clientHeight < 60;
    pre.textContent = lines.join('\n');
    if (stick) pre.scrollTop = pre.scrollHeight;
  }
  async function loop() {
    let fails = 0;
    while (alive) {
      try {
        const r = await OS.host.call(`/api/term/read?id=${encodeURIComponent(id)}&pos=${pos}`);
        fails = 0; pos = r.pos;
        if (r.data) feed(r.data);
        if (!r.alive) { feed('\n[session ended: tap the back arrow and open Terminal again]\n'); return; }
      } catch (e) {
        if (!alive) return;
        if (++fails > 5) { feed('\n[connection lost: ' + e.message + ']\n'); return; }
        await sleep(1200);
      }
    }
  }
  const submit = e => {
    e.preventDefault();
    const text = input.value;
    if (!secret && text.trim()) { past = [...past.filter(x => x !== text), text].slice(-100); }
    at = past.length; input.value = '';
    send(text + '\n');
  };
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowUp' && past.length) { at = Math.max(0, at - 1); input.value = past[at]; e.preventDefault(); }
    else if (e.key === 'ArrowDown') { at = Math.min(past.length, at + 1); input.value = past[at] || ''; e.preventDefault(); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'c' && !String(getSelection())) { send('\x03'); e.preventDefault(); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'd' && !input.value) { send('\x04'); e.preventDefault(); }
    else if (e.ctrlKey && e.key.toLowerCase() === 'l') { lines.length = 1; lines[0] = ''; cur.r = cur.c = 0; paint(); send('\n'); e.preventDefault(); }
  });
  const quick = (label, fn) => h('button', { type: 'button', class: 'chip', onclick: () => { fn(); input.focus(); } }, label);
  ctx.root.append(bar('Terminal'), h('div', { style: 'flex:1;display:flex;flex-direction:column;min-height:0;background:#111;color:#e6e6e6' },
    pre,
    h('div', { class: 'chips', style: 'padding:4px 8px;background:#1b1b1b' }, quick('Ctrl+C', () => send('\x03')), quick('Ctrl+D', () => send('\x04')),
      quick('Clear', () => { lines.length = 1; lines[0] = ''; cur.r = cur.c = 0; paint(); send('\n'); }), lock),
    h('form', { style: 'display:flex;gap:6px;padding:6px 8px;background:#1b1b1b', onsubmit: submit }, input, h('button', { class: 'btn' }, 'Send'))));
  feed('Real bash shell on this computer. Install things with sudo apt install …, or curl -fsSL https://ollama.com/install.sh | sh\nFull-screen programs (nano, vim, top) are not supported here; use cat, sed, htop -b and similar.\n\n');
  OS.host.call('/api/term/open', {}).then(r => { id = r.id; loop(); setTimeout(() => input.focus(), 200); }).catch(e => feed('[Could not start a shell: ' + e.message + ']\n'));
  ctx.onCleanup(() => { alive = false; if (id) OS.host.call('/api/term/close', { id }).catch(() => {}); });
  return { resume() { input.focus(); } };
}
const virtual = OS.apps.get('terminal');
if (virtual) {
  const original = virtual.mount;
  virtual.mount = ctx => (OS.host.system && OS.host.term ? realTerminal(ctx) : original(ctx));
}
})();

/* ---------- no browser password manager / autofill pop-ups ---------- */
(() => {
  const quiet = el => {
    if (!el.matches || !el.matches('input,textarea,form')) return;
    el.setAttribute('autocomplete', el.type === 'password' ? 'new-password' : 'off');
    el.setAttribute('data-lpignore', 'true'); el.setAttribute('data-1p-ignore', 'true'); el.setAttribute('data-form-type', 'other');
  };
  const sweep = root => { if (root.nodeType !== 1) return; quiet(root); root.querySelectorAll && root.querySelectorAll('input,textarea,form').forEach(quiet); };
  sweep(document.documentElement);
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(sweep))).observe(document.documentElement, { childList: true, subtree: true });
})();

/* ---------- smooth launch: apps grow out of the icon you tapped ---------- */
(() => {
  const win = document.getElementById('windows'), dev = document.getElementById('device');
  document.addEventListener('pointerdown', e => {
    const el = e.target.closest && e.target.closest('.app-icon,.item,.card,.tile');
    if (!el || !win) return;
    const r = el.getBoundingClientRect(), w = win.getBoundingClientRect();
    win.style.setProperty('--ox', Math.round(r.left + r.width / 2 - w.left) + 'px');
    win.style.setProperty('--oy', Math.round(r.top + r.height / 2 - w.top) + 'px');
  }, true);
  OS.on('window', () => { if (!OS.current) return; });
})();

/* ---------- stay inside the OS: no browser menus or tab shortcuts ---------- */
(fn => { if (OS.host.known) setTimeout(fn, 0); else { const off = OS.on('settings', k => { if (k === 'host') { off(); fn(); } }); } })(() => {
  if (!OS.host.system) return;
  document.addEventListener('contextmenu', e => { if (!e.target.closest || !e.target.closest('input,textarea,[contenteditable="true"]')) e.preventDefault(); });
  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
    if ((ctrl && ['t', 'n', 'w', 'tab', 'pageup', 'pagedown'].includes(k) && !(k === 'w' && e.target.closest && e.target.closest('.term'))) || (ctrl && e.shiftKey && ['t', 'n', 'w', 'q', 'i', 'j', 'c'].includes(k)) || k === 'f11' || (e.altKey && ['arrowleft', 'arrowright', 'home'].includes(k))) { e.preventDefault(); e.stopPropagation(); }
  }, true);
});
