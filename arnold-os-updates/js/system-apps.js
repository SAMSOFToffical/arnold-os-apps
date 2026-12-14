/* system-apps.js - Settings, Files, Camera, Gallery, Calculator, Clock, Notes, Browser, App Store */
'use strict';
(() => {
const { state, fs: FS, ROOT, ui: UI } = OS;
const { h, icon, iconBtn, toggle, guard, toast } = Object.assign({}, UI);

/* ---------- shared helpers ---------- */
const bytes = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : (n / 1048576).toFixed(2) + ' MB';
const bar = (title, onBack, ...actions) => h('div', { class: 'bar' }, onBack ? iconBtn('back', 'Back', onBack) : null, h('h1', {}, title), actions);
const content = (...kids) => h('div', { class: 'content' }, kids);
const list = (...rows) => h('div', { class: 'list' }, rows);
/* Factory reset: tick what to erase. Everything is ticked at first. */
function resetDialog() {
  const stateApps = () => Object.keys(OS.state.installed).map(n => ({ id: n, name: OS.state.installed[n].title || n }));
  const hostApps = () => (OS.state.hostApps || []).map(a => ({ id: a.file, name: a.name }));
  const ITEMS = [
    ['settings', 'Settings and appearance', 'Theme, wallpaper, lock screen, sounds, shortcuts'],
    ['home', 'Home screen layout', 'Pages, dock and widgets go back to the default'],
    ['apps', 'Store apps', 'Apps installed from the App Store, with their data'],
    ['host', 'Computer apps on Home', 'TLauncher, Ollama and similar. Only the Home shortcuts go; the programs stay on this computer'],
    ['data', 'App data', 'Notes, alarms and other built-in app data'],
    ['files', 'My files', 'Photos, downloads, documents and the recycle bin'],
    OS.host.system ? ['wifi', 'Saved Wi-Fi networks', 'You will need to type the passwords again'] : null
  ].filter(Boolean);
  const PRESETS = { all: ['Everything', ['settings', 'home', 'apps', 'host', 'data', 'files']], os: ['OS apps', ['apps']], files: ['All files', ['files']], host: ['Computer apps', ['host']] };
  const on = new Set(PRESETS.all[1]), appOff = new Set(), hostOff = new Set(), open = new Set();
  return UI.modal(close => {
    const body = h('div', { class: 'resetbox' });
    const sizeOf = k => k === 'apps' ? stateApps().filter(a => !appOff.has(a.id)).length : k === 'host' ? hostApps().filter(a => !hostOff.has(a.id)).length : null;
    const paint = () => {
      const kids = [h('h3', {}, 'Factory reset'), h('p', {}, 'Choose what to erase. Anything you leave unticked stays exactly as it is.'),
        h('div', { class: 'chips nowrap' }, Object.entries(PRESETS).map(([k, [l, set]]) => h('button', { class: 'chip' + (set.length === on.size && set.every(x => on.has(x)) ? ' on' : ''), onclick: () => { on.clear(); set.forEach(x => on.add(x)); appOff.clear(); hostOff.clear(); paint(); } }, l)))];
      for (const [k, title, sub] of ITEMS) {
        const list = k === 'apps' ? stateApps() : k === 'host' ? hostApps() : null, n = list ? list.length : null;
        kids.push(h('label', { class: 'rbox' + (list && !n ? ' dis' : '') }, h('input', { type: 'checkbox', checked: on.has(k) && !(list && !n), disabled: !!(list && !n), onchange: e => { e.target.checked ? on.add(k) : on.delete(k); paint(); } }),
          h('div', { class: 'grow' }, h('b', {}, title + (list ? ` (${n})` : '')), h('small', {}, list && !n ? 'None installed' : sub)),
          list && n && on.has(k) ? h('button', { class: 'btn text', onclick: e => { e.preventDefault(); open.has(k) ? open.delete(k) : open.add(k); paint(); } }, open.has(k) ? 'Hide' : 'Choose') : null));
        if (list && n && on.has(k) && open.has(k)) kids.push(h('div', { class: 'rsub' }, list.map(a => { const off = k === 'apps' ? appOff : hostOff;
          return h('label', {}, h('input', { type: 'checkbox', checked: !off.has(a.id), onchange: e => { e.target.checked ? off.delete(a.id) : off.add(a.id); paint(); } }), a.name); })));
      }
      const count = [...on].filter(k => (sizeOf(k) == null || sizeOf(k) > 0)).length;
      kids.push(h('div', { class: 'actions' }, h('button', { class: 'btn text', onclick: () => close(false) }, 'Cancel'),
        h('button', { class: 'btn danger', disabled: !count, onclick: async () => {
          const sel = { settings: on.has('settings'), home: on.has('home'), data: on.has('data'), files: on.has('files'), wifi: on.has('wifi'),
            apps: on.has('apps') ? stateApps().filter(a => !appOff.has(a.id)).map(a => a.id) : [], host: on.has('host') ? hostApps().filter(a => !hostOff.has(a.id)).map(a => a.id) : [] };
          const everything = sel.settings && sel.home && sel.data && sel.files && !appOff.size && !hostOff.size && on.has('apps') && on.has('host');
          const what = everything ? 'Everything will be permanently erased.' : [sel.settings && 'settings', sel.home && 'home layout', sel.apps.length && sel.apps.length + ' store app(s)', sel.host.length && sel.host.length + ' computer app shortcut(s)', sel.data && 'app data', sel.files && 'all your files', sel.wifi && 'saved Wi-Fi'].filter(Boolean).join(', ') + ' will be permanently erased.';
          if (!(await UI.confirm(everything ? 'Erase everything?' : 'Erase the selected items?', what, 'Erase'))) return;
          close(true);
          if (everything) await OS.factoryReset({ wifi: sel.wifi }); else await OS.resetParts(sel);
        } }, count ? `Erase ${count} item${count === 1 ? '' : 's'}` : 'Nothing selected')));
      body.replaceChildren(...kids);
    };
    paint();
    return body;
  });
}
function row(glyph, title, sub, onclick, trailing) {
  const lead = typeof glyph === 'string' ? icon(glyph) : glyph;
  const body = h('span', { class: 'grow' }, title, sub ? h('small', {}, sub) : null);
  if (onclick && !trailing) return h('button', { class: 'item', onclick }, lead, body);
  return h('div', { class: 'item', onclick, style: onclick ? 'cursor:pointer' : '' }, lead, body, trailing);
}
const loadImage = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not read image')); i.src = src; });
const readAsDataURL = file => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
const isText = n => n.mime.startsWith('text/') || n.mime === 'application/json';
function download(path) {
  const n = FS.stat(path);
  let blob;
  if (n.data.startsWith('data:')) {
    const raw = atob(n.data.slice(n.data.indexOf(',') + 1));
    blob = new Blob([Uint8Array.from(raw, c => c.charCodeAt(0))], { type: n.mime });
  } else blob = new Blob([n.data], { type: n.mime });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: FS.base(path) });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
async function confirmDelete(path) {
  if (!(await UI.confirm(`Delete “${FS.base(path)}”?`, 'It moves to the recycle bin in Files.', 'Delete'))) return false;
  await FS.trash(path);
  return true;
}

/* ---------- image filters (shared by Camera and Gallery) ---------- */
const FILTERS = {
  None: null,
  Mono: (r, g, b) => { const l = .299 * r + .587 * g + .114 * b; return [l, l, l]; },
  Sepia: (r, g, b) => [.393 * r + .769 * g + .189 * b, .349 * r + .686 * g + .168 * b, .272 * r + .534 * g + .131 * b],
  Warm: (r, g, b) => [r * 1.15 + 8, g * 1.03, b * .85],
  Cool: (r, g, b) => [r * .86, g, b * 1.18 + 8],
  Vivid: (r, g, b) => { const l = (r + g + b) / 3; return [l + (r - l) * 1.5, l + (g - l) * 1.5, l + (b - l) * 1.5]; },
  Invert: (r, g, b) => [255 - r, 255 - g, 255 - b]
};
function applyFilter(canvas, name) {
  const fn = FILTERS[name];
  if (!fn) return;
  const g = canvas.getContext('2d'), img = g.getImageData(0, 0, canvas.width, canvas.height), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const [r, gg, b] = fn(d[i], d[i + 1], d[i + 2]); d[i] = r; d[i + 1] = gg; d[i + 2] = b; }
  g.putImageData(img, 0, 0);
}

/* =================== Settings =================== */
function settings(ctx) {
  const root = ctx.root;
  let page = ctx.args?.page || 'main', appId = ctx.args?.id || null, scroll = 0;
  const go = (p, id) => { page = p; if (id) appId = id; scroll = 0; render(true); };
  const up = { main: null, app: 'apps' };
  const back = () => { if (page === 'main') return false; go(page in up ? up[page] : 'main'); return true; };
  const switchRow = (glyph, title, sub, key, fn) => row(glyph, title, sub, null, toggle(state[key], v => fn ? fn(v) : OS.set(key, v), title));
  const choices = (key, options) => h('div', { class: 'item chips' }, options.map(([v, label]) => h('button', { class: 'chip' + (state[key] === v ? ' on' : ''), onclick: () => OS.set(key, v) }, label)));

  async function setLock(type) {
    if (state.lock && !(await verify())) return;
    const label = type === 'pin' ? 'PIN' : 'password';
    const first = await UI.prompt(`New ${label}`, '', 'password');
    if (first === null) return;
    if (type === 'pin' ? !/^\d{4,16}$/.test(first) : first.length < 4 || first.length > 64) return toast(type === 'pin' ? 'Use 4 to 16 digits' : 'Use 4 to 64 characters');
    const second = await UI.prompt(`Confirm ${label}`, '', 'password');
    if (second === null) return;
    if (first !== second) return toast('They did not match');
    const salt = Math.random().toString(36).slice(2);
    OS.set('lock', { type, salt, hash: UI.hash(first, salt) });
    toast('Screen lock set');
  }
  async function verify() {
    const current = await UI.prompt(`Enter current ${state.lock.type === 'pin' ? 'PIN' : 'password'}`, '', 'password');
    if (current === null) return false;
    if (UI.checkSecret(current)) return true;
    toast('Incorrect');
    return false;
  }

  async function wifiPicker() {
    const data = await guard(() => OS.host.call('/api/wifi'));
    if (!data) return;
    UI.menu('Wi-Fi networks', data.networks.map(n => [`${n.ssid}${n.active ? ' (connected)' : ''} · ${n.signal}%${n.secure ? ' 🔒' : ''}`, 'wifi', async () => {
      const password = n.secure && !n.active ? await UI.prompt('Password for ' + n.ssid, '', 'password') : '';
      if (password === null) return;
      toast('Connecting… this can take up to a minute');
      try { await OS.host.call('/api/wifi', { ssid: n.ssid, password }); toast('Connected to ' + n.ssid); OS.host.call('/api/sys/info').then(i => { OS.host.info = i; }).catch(() => {}); }
      catch (e) { OS.ext.wifiFailed(n.ssid, e.message); }
    }]));
  }
  const env = { go, render: () => render(), row, list, switchRow, choices, root };
  const pages = {
    main: () => ['Settings', [list(
      row('wifi', 'Network & internet', OS.host.system && OS.netLabel ? (state.wifi && !state.airplane ? (OS.netLabel() === 'Not connected' ? 'Wi-Fi on, not connected' : 'Connected to ' + OS.netLabel()) : OS.netLabel()) : state.airplane ? 'Airplane mode' : state.wifi ? 'Wi-Fi connected' : 'Wi-Fi off', () => go('network')),
      row('palette', 'Wallpaper & style', 'Colors, dark theme, home layout', () => go('style')),
      row('lock', 'Security', state.lock ? `Screen lock: ${state.lock.type}` : 'Screen lock: swipe', () => go('security')),
      row('display', 'Display', 'Brightness, font size, timeout', () => go('display')),
      row('vol', 'Sound & notifications', `Volume ${state.volume}%`, () => go('sound')),
      row('storage', 'Storage', bytes(Object.values(FS.usage()).reduce((a, b) => a + b, 0)) + ' used', () => go('storage')),
      OS.ext ? OS.ext.mainRows(env) : null,
      row('apps', 'Apps', `${OS.apps.size} installed`, () => go('apps')),
      row('info', 'System', 'Arnold OS ' + OS.build.version + ' by SAMSOFT', () => go('system')))]],
    network: () => ['Network & internet', [list(
      switchRow('wifi', 'Wi-Fi', OS.host.system ? ((OS.host.info?.ssid ? 'Connected to ' + OS.host.info.ssid : state.wifi ? 'On, not connected' : 'Off')) : 'Simulated here. On the Arnold OS USB this is the real radio.', 'wifi'),
      switchRow('bt', 'Bluetooth', OS.host.system ? 'Real Bluetooth radio' : 'Simulated here', 'bluetooth'),
      switchRow('plane', 'Airplane mode', 'Turns off Wi-Fi and Bluetooth', 'airplane', UI.setAirplane)),
      OS.host.system ? list(row('wifi', 'Wi-Fi networks', 'Scan and connect this computer', () => wifiPicker())) : null,
      OS.ext ? OS.ext.network(env) : null]],
    style: () => {
      const walls = h('div', { class: 'walls' }, Object.keys(UI.WALLS).map(k => {
        const c = h('canvas', { width: 180, height: 320 });
        UI.paintWallpaper(c, k);
        return h('button', { class: state.wallpaper === k ? 'on' : '', 'aria-label': k + ' wallpaper', onclick: () => OS.set('wallpaper', k) }, c);
      }), FS.exists('/data/wallpaper.jpg') ? h('button', { class: state.wallpaper === 'custom' ? 'on' : '', 'aria-label': 'custom wallpaper', onclick: () => OS.set('wallpaper', 'custom') }, h('img', { src: FS.read('/data/wallpaper.jpg'), alt: '' })) : null);
      const swatches = h('div', { class: 'item swatches' }, [['wallpaper', null], ...Object.entries(UI.ACCENTS)].map(([k, hu]) => h('button', {
        class: 'swatch' + (state.accent === k ? ' on' : ''), title: k === 'wallpaper' ? 'From wallpaper' : k, 'aria-label': 'accent ' + k,
        style: `background:${hu === null ? 'conic-gradient(#e66,#ec6,#6c8,#6ae,#b7e,#e66)' : `hsl(${hu},60%,50%)`}`, onclick: () => OS.set('accent', k)
      })));
      return ['Wallpaper & style', [h('h2', {}, 'Wallpaper'), walls,
        h('button', { class: 'btn tonal', style: 'margin-bottom:14px', onclick: () => guard(async () => { const [f] = await UI.pickFiles('image/*'); if (f) await UI.setWallpaperImage(await readAsDataURL(f)); }) }, 'Upload image'),
        h('h2', {}, 'Accent color (first one follows the wallpaper)'), list(swatches),
        list(switchRow('moon', 'Dark theme', null, 'dark')),
        h('h2', {}, 'Home screen'), h('p', { class: 'muted', style: 'margin:0 6px 8px' }, 'Add widgets by holding an empty spot on the home screen.'), list(switchRow('palette', 'Themed icons', 'Icons follow your accent color', 'themedIcons'), choices('cols', [[3, '3 columns'], [4, '4 columns'], [5, '5 columns']])),
        h('h2', {}, 'Icon shape'), list(h('div', { class: 'item chips' }, ['circle', 'squircle', 'square'].map(v => h('button', { class: 'chip' + ((state.iconShape || 'circle') === v ? ' on' : ''), onclick: () => OS.set('iconShape', v) }, v))))]];
    },
    security: () => ['Security', [h('h2', {}, 'Screen lock'), list(
      row('lock', state.lock?.type === 'pin' ? 'Change PIN' : 'Set PIN', '4 to 16 digits', () => setLock('pin')),
      row('lock', state.lock?.type === 'password' ? 'Change password' : 'Set password', 'At least 4 characters', () => setLock('password')),
      state.lock ? row('trash', 'Remove screen lock', 'Swipe to unlock', async () => { if (await verify()) { OS.set('lock', null); toast('Screen lock removed'); } }) : null,
      row('power', 'Lock now', null, () => UI.lock())),
      h('p', { class: 'muted' }, 'This lock hides the screen. It does not encrypt data stored in your browser.')]],
    display: () => ['Display', [h('h2', {}, 'Brightness'), list(h('div', { class: 'item' }, UI.sliderRow('sun', 'brightness', 10, 'Brightness'))),
      h('h2', {}, 'Font size'), list(choices('fontScale', [[.85, 'Small'], [1, 'Default'], [1.15, 'Large'], [1.3, 'Largest']])),
      h('h2', {}, 'Screen timeout'), list(choices('timeout', [[15, '15 sec'], [30, '30 sec'], [120, '2 min'], [600, '10 min'], [0, 'Never']])),
      list(switchRow('moon', 'Dark theme', null, 'dark')),
      OS.ext ? OS.ext.display(env) : null]],
    sound: () => ['Sound & notifications', [list(h('div', { class: 'item' }, UI.sliderRow('vol', 'volume', 0, 'Volume'))), list(
      switchRow('dnd', 'Do Not Disturb', 'No pop-ups or notification sounds. Alarms still ring.', 'dnd'),
      row('vol', 'Play test sound', null, () => [523, 659, 784].forEach((f, i) => OS.audio.tone(f, .3, i * .12))),
      row('info', 'Send test notification', null, () => OS.notify({ title: 'Test notification', text: 'Swipe it away or tap to open Settings.' })))]],
    storage: () => {
      const u = FS.usage(), total = Object.values(u).reduce((a, b) => a + b, 0) || 1;
      const colors = ['#4f8ef7', '#a66bf0', '#f2a93b', '#3bb273', '#999', '#e5647a', '#2bb3c0'];
      return ['Storage', [h('div', { class: 'huge' }, bytes(total === 1 ? 0 : total)),
        h('div', { class: 'progress' }, Object.values(u).map((v, i) => h('div', { style: `width:${v / total * 100}%;background:${colors[i]}` }))),
        list(Object.entries(u).map(([k, v], i) => row(h('span', { style: `width:14px;height:14px;border-radius:7px;background:${colors[i]}` }), k, bytes(v)))),
        h('p', { class: 'muted', style: 'margin:0 6px 12px' }, 'Stored with ' + FS.mode()),
        h('h2', {}, 'Backup'), list(
          row('down', 'Back up to a file', 'Files, apps and settings. The file is not encrypted.', () => {
            const url = URL.createObjectURL(new Blob([OS.backup()], { type: 'application/json' }));
            const a = h('a', { href: url, download: `web-os-backup-${new Date().toISOString().slice(0, 10)}.json` });
            document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
          }),
          row('upload', 'Restore from a file', 'Replaces everything here', () => guard(async () => {
            const [f] = await UI.pickFiles('.json,application/json');
            if (!f) return;
            const data = OS.parseBackup(await f.text());
            if (await UI.confirm('Replace everything with this backup?', 'A backup can contain apps that run code. Only restore files you made or trust.', 'Restore')) await OS.restoreBackup(data);
          }))),
        list(row('trash', 'Clear cache', 'Thumbnails (rebuilt when needed)', async () => { await FS.remove('/data/cache'); toast('Cache cleared'); render(); }),
          row('power', 'Factory reset', 'Choose what to erase: everything, apps, files or settings', () => resetDialog()))]];
    },
    apps: () => ['Apps', [list([...OS.apps.values()].sort((a, b) => a.name.localeCompare(b.name)).map(a =>
      row(UI.appArt(a.id), a.name, (a.system ? 'System app' : 'Installed from store') + (OS.tasks.some(t => t.id === a.id) ? ' · running' : ''), () => go('app', a.id))))]],
    app: () => {
      const a = OS.apps.get(appId);
      if (!a) return pages.apps();
      const running = OS.tasks.some(t => t.id === a.id);
      const size = new Blob([JSON.stringify(state.appData[a.id] || {})]).size;
      return [a.name, [h('div', { class: 'center' },
        h('button', { class: 'btn', onclick: () => OS.launch(a.id) }, 'Open'),
        h('button', { class: 'btn tonal', disabled: !running || a.id === 'settings', onclick: () => { OS.kill(a.id); toast(a.name + ' stopped'); render(); } }, 'Force stop'),
        a.host ? h('button', { class: 'btn danger', onclick: () => { OS.ext.removeHostApp(a.file); go('apps'); } }, 'Remove from home screen') : null,
        a.system ? null : h('button', { class: 'btn danger', onclick: async () => { if (await UI.confirm(`Uninstall ${a.name}?`, '', 'Uninstall')) { OS.store.uninstall(a.key || a.name); go('apps'); } } }, 'Uninstall')),
        list(row('storage', 'App data', bytes(size)),
          row('trash', 'Clear data', 'Reset this app’s saved data and permissions', async () => {
            if (!(await UI.confirm(`Clear data for ${a.name}?`, 'Shared files in storage are kept.', 'Clear'))) return;
            if (a.id !== 'settings') OS.kill(a.id);
            delete state.appData[a.id]; delete state.perms[a.id]; OS.save();
            if (!a.system) OS.store.clearHtmlData(a.key || a.name);
            if (a.id === 'gallery') await FS.remove('/data/cache');
            toast('Data cleared'); render();
          })),
        a.permissions.length ? h('h2', {}, 'Permissions') : null,
        a.permissions.length ? list(a.permissions.map(p => row('check', p[0].toUpperCase() + p.slice(1), OS.PERMS[p], null,
          toggle(OS.perms.has(a.id, p), v => { OS.perms.set(a.id, p, v); if (!v) OS.kill(a.id); render(); }, p)))) : null,
        a.system ? null : list(row('info', 'Version ' + a.record.config.version, a.record.config.category))]];
    },
    system: () => ['System', [h('h2', {}, 'Navigation'), list(choices('nav', [['buttons', '3-button'], ['gesture', 'Gestures']])),
      h('div', { class: 'about-hero' }, h('b', {}, 'SAMSOFT'), h('span', {}, 'Arnold OS ' + OS.build.version), h('small', {}, 'Made by SAMSOFT · © 2026 SAMSOFT')),
      h('h2', {}, 'About'), list(
        row('info', 'Made by', 'SAMSOFT'),
        row('info', 'Arnold OS version', OS.build.version), row('info', 'Build number', OS.build.number),
        OS.build.updatedAt ? row('info', 'Last system update', new Date(OS.build.updatedAt).toLocaleString()) : null,
        row('info', 'Kernel version', OS.build.kernel), row('info', 'Security update', OS.build.patch),
        row('display', 'Screen', `${root.clientWidth} × ${root.clientHeight} @ ${devicePixelRatio}x`),
        row('battery', 'Battery', Math.round(UI.battery.level * 100) + '%' + (UI.battery.real ? '' : ' (browser does not report it)')),
        row('info', 'Browser', navigator.userAgent)),
      OS.ext ? OS.ext.system(env) : null]]
  };
  function render(fresh) {
    const old = root.querySelector('.content');
    if (!fresh && old) scroll = old.scrollTop;
    const [title, body] = (pages[page] || (() => (OS.ext && OS.ext.page(page, env)) || pages.main()))();
    const box = content(body);
    root.replaceChildren(bar(title, page === 'main' ? null : back), box);
    box.scrollTop = scroll;
  }
  ctx.onCleanup(OS.on('settings', key => { if (key !== 'brightness' && key !== 'volume') render(); }));
  ctx.onCleanup(OS.on('apps', () => render()));
  render(true);
  return { back, resume: () => render(), open: a => go(a.page, a.id) };
}

/* =================== Files =================== */
function files(ctx) {
  const root = ctx.root;
  let dir = ROOT, editing = null, dirty = false;
  const kind = n => n.type === 'dir' ? 'folder' : n.mime.startsWith('image/') ? 'image' : n.mime.startsWith('audio/') ? 'vol' : 'file';
  const pretty = p => p === ROOT ? 'Internal storage' : FS.base(p);
  const mimeFor = name => /\.json$/i.test(name) ? 'application/json' : 'text/plain';

  async function create(folder) {
    const name = await UI.prompt(folder ? 'New folder' : 'New text file', folder ? '' : 'untitled.txt');
    if (name === null) return;
    await guard(async () => {
      const path = FS.join(dir, FS.validName(name));
      if (FS.exists(path)) throw new Error('That name is taken');
      if (folder) await FS.mkdir(path);
      else { await FS.write(path, '', mimeFor(name)); edit(path); }
    });
  }
  async function importFiles() {
    const picked = await UI.pickFiles('', { multiple: true });
    const target = dir;
    let count = 0;
    for (const f of picked) await guard(async () => {
      const textual = /^text\/|json$/.test(f.type) || /\.(txt|md|json|csv|log|js|css|html)$/i.test(f.name);
      const data = textual ? await f.text() : await readAsDataURL(f);
      const mime = f.type || (textual ? mimeFor(f.name) : 'application/octet-stream');
      await FS.write(FS.unique(FS.join(target, f.name)), data, mime);
      count++;
    });
    if (picked.length) toast(`Imported ${count} of ${picked.length}`);
  }
  function chooseFolder(source, verb) {
    const dirs = [ROOT, ...allDirs(ROOT)].filter(d => d !== source && !d.startsWith(source + '/'));
    return UI.modal(close => [h('h3', {}, verb + ' to'), h('div', { class: 'list' }, dirs.map(d => h('button', { class: 'item', onclick: () => close(d) }, icon('folder'), d === ROOT ? 'Internal storage' : d.slice(ROOT.length + 1))))]);
  }
  const allDirs = d => FS.list(d).filter(n => n.type === 'dir').flatMap(n => [n.path, ...allDirs(n.path)]);
  function actions(n) {
    UI.menu(FS.base(n.path), [
      ['Open', 'check', () => openNode(n)],
      ['Rename', 'edit', async () => { const name = await UI.prompt('Rename', FS.base(n.path)); if (name !== null) await guard(() => FS.rename(n.path, name)); }],
      ['Move', 'folder', async () => { const d = await chooseFolder(n.path, 'Move'); if (d && d !== FS.parent(n.path)) await guard(() => FS.move(n.path, d)); }],
      ['Copy', 'file', async () => { const d = await chooseFolder(n.path, 'Copy'); if (d) await guard(() => FS.copy(n.path, d)); }],
      n.type === 'file' && ['Export to device', 'down', () => download(n.path)],
      ['Details', 'info', () => UI.confirm(FS.base(n.path), `${n.path}\nType: ${n.type === 'dir' ? 'Folder' : n.mime}\nSize: ${bytes(n.type === 'dir' ? FS.walk(n.path).reduce((a, f) => a + f.size, 0) : n.size)}\nModified: ${new Date(n.mtime).toLocaleString()}`, 'Close', null)],
      ['Delete', 'trash', () => guard(() => confirmDelete(n.path))]
    ]);
  }
  function openNode(n) {
    if (n.type === 'dir') { dir = n.path; render(); }
    else if (n.mime.startsWith('image/')) OS.launch('gallery', { path: n.path });
    else if (n.mime.startsWith('audio/')) UI.modal(close => [h('h3', {}, FS.base(n.path)), h('audio', { controls: true, autoplay: true, src: n.data, volume: state.volume / 100, style: 'width:100%' }), h('button', { class: 'btn', onclick: () => close() }, 'Close')]);
    else if (isText(n)) edit(n.path);
    else UI.confirm(FS.base(n.path), 'This file type has no viewer. Export it to open it on your device.', 'Export').then(ok => { if (ok) download(n.path); });
  }
  function edit(path) {
    editing = path; dirty = false;
    const area = h('textarea', { class: 'editor', value: FS.read(path), 'aria-label': 'File contents', spellcheck: false, oninput: () => { dirty = true; } });
    const save = () => guard(async () => {
      if (path.endsWith('.json') && area.value.trim()) { try { JSON.parse(area.value); } catch (e) { toast('Saved, but this is not valid JSON'); } }
      await FS.write(path, area.value, FS.stat(path)?.mime || mimeFor(path));
      dirty = false; toast('Saved');
    });
    root.replaceChildren(bar(FS.base(path), () => leave(), iconBtn('down', 'Export', async () => { await save(); download(path); }), iconBtn('check', 'Save', save)), area);
    root.save = save;
  }
  async function leave() {
    if (dirty && await UI.confirm('Save changes?', '', 'Save', 'Discard')) await root.save();
    editing = null; dirty = false; render();
  }
  function bin() {
    editing = 'bin'; dirty = false;
    const items = (state.trash || []).filter(t => FS.exists('/data/trash/' + t.id));
    const act = fn => guard(async () => { await fn(); bin(); });
    root.replaceChildren(bar('Recycle bin', () => leave()), content(
      items.length ? list(items.map(t => row('trash', FS.base(t.from), `${FS.parent(t.from).replace(ROOT, 'Internal storage')} · ${new Date(t.time).toLocaleString()}`, null, [
        h('button', { class: 'btn text', onclick: () => act(async () => { await FS.restore(t.id); toast('Restored'); }) }, 'Restore'),
        iconBtn('x', 'Delete forever ' + FS.base(t.from), () => act(async () => { if (await UI.confirm('Delete forever?', FS.base(t.from), 'Delete')) await FS.purge(t.id); }))]))) : h('div', { class: 'empty' }, 'The recycle bin is empty'),
      items.length ? h('button', { class: 'btn danger', onclick: () => act(async () => { if (await UI.confirm('Empty the recycle bin?', 'This cannot be undone.', 'Empty')) for (const t of items) await FS.purge(t.id); }) }, 'Empty bin') : null));
  }
  function render() {
    if (editing) return;
    while (!FS.exists(dir)) dir = FS.parent(dir);
    const items = FS.list(dir);
    const crumbs = [];
    for (let p = dir; p.startsWith(ROOT); p = FS.parent(p)) crumbs.unshift(p);
    root.replaceChildren(
      bar(pretty(dir), dir === ROOT ? null : () => { dir = FS.parent(dir); render(); },
        iconBtn('trash', 'Recycle bin', bin), iconBtn('folder', 'New folder', () => create(true)), iconBtn('plus', 'New text file', () => create(false)), iconBtn('upload', 'Import from device', importFiles)),
      content(h('div', { class: 'chips', style: 'margin-bottom:10px' }, crumbs.map(p => h('button', { class: 'chip' + (p === dir ? ' on' : ''), onclick: () => { dir = p; render(); } }, pretty(p)))),
        items.length ? list(items.map(n => row(kind(n), FS.base(n.path), n.type === 'dir' ? `${FS.list(n.path).length} items` : `${bytes(n.size)} · ${new Date(n.mtime).toLocaleDateString()}`,
          () => openNode(n), iconBtn('more', 'More actions for ' + FS.base(n.path), e => { e.stopPropagation(); actions(n); })))) : h('div', { class: 'empty' }, 'This folder is empty')));
  }
  ctx.onCleanup(OS.on('fs', render));
  render();
  const reveal = args => { const n = args?.path && FS.stat(args.path); if (!n) return; dir = FS.parent(n.path); editing = null; render(); openNode(n); };
  reveal(ctx.args);
  return {
    open: reveal,
    back() { if (editing) { leave(); return true; } if (dir !== ROOT) { dir = FS.parent(dir); render(); return true; } return false; }
  };
}

/* =================== Camera =================== */
function camera(ctx) {
  const root = ctx.root;
  const opts = Object.assign({ facing: 'environment', filter: 'None', timer: 0, zoom: 1 }, ctx.data.get('opts', {}));
  const video = h('video', { muted: true, playsInline: true, autoplay: true });
  const view = h('canvas', { width: 720, height: 960, 'aria-label': 'Viewfinder' });
  const g = view.getContext('2d');
  const status = h('small', { style: 'padding:0 8px' });
  const countdown = h('div', { class: 'countdown' });
  let stream = null, raf = 0, active = true, request = 0, counting = 0, panX = 0, focus = null;
  const save = () => ctx.data.set('opts', opts);
  const cssFilter = { None: 'none', Mono: 'grayscale(1)', Sepia: 'sepia(1)', Warm: 'sepia(.35) saturate(1.3)', Cool: 'hue-rotate(15deg) saturate(.9) brightness(1.05)', Vivid: 'saturate(1.6)', Invert: 'invert(1)' };

  function simulate(t) {
    const W = view.width, H = view.height;
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#2c5f9e'); sky.addColorStop(.65, '#f6c08a');
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    const dot = (x, y, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
    if (opts.facing === 'user') {
      const bob = Math.sin(t / 700) * 10;
      dot(W / 2 + panX * .2, H * 1.02, W * .42, '#33415c');
      g.fillStyle = '#c98f6b'; g.fillRect(W / 2 - 55, H * .58 + bob, 110, 120);
      dot(W / 2, H * .45 + bob, 175, '#e0a880');
      g.fillStyle = '#3b2a20'; g.beginPath(); g.arc(W / 2, H * .43 + bob, 188, Math.PI, 0); g.fill();
      const blink = t % 3500 < 150;
      for (const s of [-1, 1]) { g.fillStyle = '#222'; g.fillRect(W / 2 + s * 65 - 18, H * .45 + bob - (blink ? 2 : 14), 36, blink ? 4 : 28); }
      g.strokeStyle = '#8a3b3b'; g.lineWidth = 10; g.beginPath(); g.arc(W / 2, H * .49 + bob, 70, .4, Math.PI - .4); g.stroke();
    } else {
      dot(W * .72 + panX * .1, H * .27, 70, '#fff1b8');
      for (let i = 0; i < 5; i++) {
        const x = ((i * 230 + t / 60 + panX * .3) % (W + 300) + W + 300) % (W + 300) - 150, y = 80 + (i % 3) * 90;
        dot(x, y, 38, '#fffc'); dot(x + 42, y + 8, 48, '#fffc'); dot(x + 90, y, 32, '#fffc');
      }
      ['#51607a', '#3f6b57', '#254a36'].forEach((color, layer) => {
        g.fillStyle = color; g.beginPath(); g.moveTo(0, H);
        for (let x = 0; x <= W; x += 20) g.lineTo(x, H * (.55 + layer * .12) + Math.sin((x - panX * (layer + 1) * .5) / (150 - layer * 30) + layer * 2) * (60 - layer * 12));
        g.lineTo(W, H); g.fill();
      });
      for (let i = 0; i < 3; i++) {
        const x = (t / 9 + i * 160) % (W + 100) - 50, y = H * .36 + i * 30 + Math.sin(t / 300 + i) * 8, flap = Math.sin(t / 110 + i) * 12;
        g.strokeStyle = '#1b2330'; g.lineWidth = 4; g.beginPath(); g.moveTo(x - 20, y - flap); g.lineTo(x, y); g.lineTo(x + 20, y - flap); g.stroke();
      }
    }
  }
  function frame(t) {
    raf = 0;
    if (!active) return;
    const live = stream && video.videoWidth;
    if (live) {
      if (view.width !== video.videoWidth || view.height !== video.videoHeight) { view.width = video.videoWidth; view.height = video.videoHeight; }
    } else if (view.width !== 720 || view.height !== 960) { view.width = 720; view.height = 960; }
    const W = view.width, H = view.height;
    g.save();
    g.translate(W / 2, H / 2); g.scale(opts.zoom * (live && opts.facing === 'user' ? -1 : 1), opts.zoom); g.translate(-W / 2, -H / 2);
    if (live) g.drawImage(video, 0, 0, W, H); else simulate(t);
    g.restore();
    if (focus && t - focus.t < 900) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeRect(focus.x - 40, focus.y - 40, 80, 80); }
    raf = requestAnimationFrame(frame);
  }
  const run = () => { if (!raf && active) raf = requestAnimationFrame(frame); };
  function stopStream() { stream?.getTracks().forEach(t => t.stop()); stream = null; video.srcObject = null; }
  async function startStream() {
    stopStream();
    const mine = ++request;
    status.textContent = 'Starting camera…';
    let note = 'Simulated camera';
    if (await OS.perms.request('camera', 'camera') && navigator.mediaDevices?.getUserMedia) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: opts.facing }, audio: false });
        if (mine !== request || !active) { s.getTracks().forEach(t => t.stop()); return; }
        stream = s; video.srcObject = s;
        await video.play();
        note = 'Live camera';
      } catch (e) { console.warn('Camera unavailable', e.name); note = 'No webcam access · simulated'; }
    } else note = 'Simulated camera';
    if (mine === request) status.textContent = note;
  }
  async function capture() {
    const c = h('canvas', { width: view.width, height: view.height });
    focus = null;
    frame(performance.now()); cancelAnimationFrame(raf); raf = 0;
    c.getContext('2d').drawImage(view, 0, 0);
    run();
    applyFilter(c, opts.filter);
    const d = new Date(), p = n => String(n).padStart(2, '0');
    const name = `IMG_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`;
    view.style.opacity = .2; setTimeout(() => { view.style.opacity = 1; }, 120);
    OS.audio.tone(1500, .05, 0, 'square', .15); OS.audio.tone(900, .07, .06, 'square', .15);
    await guard(async () => { await FS.write(FS.unique(`${ROOT}/DCIM/Camera/${name}`), c.toDataURL('image/png'), 'image/png'); toast('Saved to DCIM/Camera'); });
    thumb();
  }
  function cancelTimer() { clearInterval(counting); counting = 0; countdown.textContent = ''; }
  function shoot() {
    if (counting) return cancelTimer();
    if (!opts.timer) return capture();
    let left = opts.timer;
    countdown.textContent = left;
    counting = setInterval(() => {
      left--;
      OS.audio.tone(700, .08);
      countdown.textContent = left || '';
      if (!left) { cancelTimer(); capture(); }
    }, 1000);
  }
  const thumbBtn = h('button', { class: 'round-thumb', 'aria-label': 'Open last photo' });
  function thumb() {
    const last = FS.walk(`${ROOT}/DCIM`).filter(n => n.mime.startsWith('image/')).sort((a, b) => b.mtime - a.mtime)[0];
    thumbBtn.replaceChildren(last ? h('img', { src: last.data, alt: '' }) : icon('image'));
    thumbBtn.onclick = () => OS.launch('gallery', last ? { path: last.path } : undefined);
  }
  const filterStrip = h('div', { class: 'strip' });
  const timerBtn = h('button', { class: 'chip', onclick: () => { opts.timer = { 0: 3, 3: 10, 10: 0 }[opts.timer]; save(); paint(); } });
  function paint() {
    view.style.filter = cssFilter[opts.filter];
    timerBtn.textContent = opts.timer ? `Timer ${opts.timer}s` : 'Timer off';
    filterStrip.replaceChildren(...Object.keys(FILTERS).map(f => h('button', { class: 'chip' + (f === opts.filter ? ' on' : ''), onclick: () => { opts.filter = f; save(); paint(); } }, f)));
  }
  let startPan = 0;
  UI.drag(view, {
    start: () => { startPan = panX; },
    move: dx => { panX = startPan + dx * 2; },
    end: (dx, dy, e, ms, moved) => {
      if (moved) return;
      const r = view.getBoundingClientRect(), k = Math.min(r.width / view.width, r.height / view.height);
      focus = { x: (e.clientX - r.left - (r.width - view.width * k) / 2) / k, y: (e.clientY - r.top - (r.height - view.height * k) / 2) / k, t: performance.now() };
    }
  });
  root.classList.add('cam');
  root.append(
    h('div', { class: 'bar' }, status, h('span', { style: 'flex:1' }), timerBtn),
    h('div', { class: 'viewer' }, view, countdown),
    h('label', { class: 'slider', style: 'padding:4px 20px' }, 'Zoom', h('input', { type: 'range', min: 1, max: 3, step: .1, value: opts.zoom, oninput: e => { opts.zoom = +e.target.value; save(); } })),
    filterStrip,
    h('div', { class: 'controls' }, thumbBtn, h('button', { class: 'shutter', 'aria-label': 'Take photo', onclick: shoot }),
      h('button', { class: 'round-thumb', 'aria-label': 'Switch front or rear camera', onclick: () => { opts.facing = opts.facing === 'user' ? 'environment' : 'user'; save(); startStream(); } }, icon('flip'))));
  ctx.listen(window, 'keydown', e => { if (e.code === 'Space') { e.preventDefault(); shoot(); } });
  paint(); thumb(); run(); startStream();
  const pause = () => { if (!active) return; active = false; request++; cancelTimer(); cancelAnimationFrame(raf); raf = 0; stopStream(); };
  return { pause, destroy: pause, resume() { if (active) return; active = true; thumb(); run(); startStream(); } };
}

/* =================== Gallery =================== */
async function thumbnail(node) {
  const key = '/data/cache/thumbs/' + encodeURIComponent(node.path) + '_' + node.mtime;
  if (FS.exists(key)) return FS.read(key);
  const img = await loadImage(node.data);
  const c = h('canvas', { width: 200, height: 200 }), s = Math.min(img.width, img.height) || 200;
  c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 200, 200);
  const url = c.toDataURL('image/jpeg', .8);
  await FS.write(key, url, 'image/jpeg');
  return url;
}
function gallery(ctx) {
  const root = ctx.root;
  let mode = 'grid', current = ctx.args?.path || null, album = 'All';
  const images = () => [ROOT + '/DCIM', ROOT + '/Pictures'].flatMap(d => FS.walk(d)).filter(n => n.mime.startsWith('image/')).sort((a, b) => b.mtime - a.mtime);
  const albumOf = n => FS.base(FS.parent(n.path));

  function grid() {
    mode = 'grid'; current = null;
    const all = images(), albums = ['All', ...new Set(all.map(albumOf))];
    if (!albums.includes(album)) album = 'All';
    const shown = all.filter(n => album === 'All' || albumOf(n) === album);
    const box = h('div', { class: 'thumbs' }, shown.map(n => {
      const img = h('img', { alt: FS.base(n.path) });
      thumbnail(n).then(u => { img.src = u; }).catch(() => { img.src = n.data; });
      return h('button', { 'data-path': n.path, onclick: () => view(n.path) }, img);
    }));
    root.replaceChildren(
      bar('Gallery', null, iconBtn('upload', 'Import images', () => guard(async () => {
        for (const f of await UI.pickFiles('image/*', { multiple: true })) await FS.write(FS.unique(`${ROOT}/Pictures/${f.name}`), await readAsDataURL(f), f.type || 'image/png');
        grid();
      }))),
      content(h('div', { class: 'chips', style: 'margin-bottom:10px' }, albums.map(a => h('button', { class: 'chip' + (a === album ? ' on' : ''), onclick: () => { album = a; grid(); } }, a))),
        shown.length ? box : h('div', { class: 'empty' }, 'No pictures yet. Take one with Camera or import some.')));
  }
  function view(path) {
    const node = FS.stat(path);
    if (!node) return grid();
    mode = 'view'; current = path;
    const img = h('img', { src: node.data, alt: FS.base(path), draggable: false });
    const stage = h('div', { class: 'viewer' }, img);
    let scale = 1, x = 0, y = 0, pinch = 0;
    const pointers = new Map();
    const apply = () => { if (scale <= 1) { scale = 1; x = y = 0; } img.style.transform = `translate(${x}px,${y}px) scale(${scale})`; };
    const zoom = k => { scale = Math.min(6, scale * k); apply(); };
    const step = d => { const all = images(); const i = all.findIndex(n => n.path === path); if (i >= 0 && all.length > 1) view(all[(i + d + all.length) % all.length].path); };
    let sx = 0, multi = false;
    stage.addEventListener('pointerdown', e => { stage.setPointerCapture(e.pointerId); if (!pointers.size) { sx = e.clientX; multi = false; } else multi = true; pointers.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; });
    stage.addEventListener('pointermove', e => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) zoom(d / pinch);
        pinch = d;
      } else if (scale > 1) { x += e.clientX - prev[0]; y += e.clientY - prev[1]; apply(); }
    });
    const lift = e => {
      if (!pointers.delete(e.pointerId)) return;
      if (e.type === 'pointerup' && !pointers.size && !multi && scale === 1 && Math.abs(e.clientX - sx) > 60) step(e.clientX < sx ? 1 : -1);
    };
    stage.addEventListener('pointerup', lift); stage.addEventListener('pointercancel', lift);
    stage.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15); }, { passive: false });
    stage.addEventListener('dblclick', () => { scale = scale > 1 ? 1 : 2.5; apply(); });
    root.replaceChildren(
      bar(FS.base(path), grid, iconBtn('info', 'Image info', () => UI.confirm('Details', `Name: ${FS.base(path)}\nFolder: ${FS.parent(path)}\nDimensions: ${img.naturalWidth} × ${img.naturalHeight}\nType: ${node.mime}\nSize: ${bytes(node.size)}\nModified: ${new Date(node.mtime).toLocaleString()}`, 'Close', null))),
      stage,
      h('div', { class: 'center' },
        iconBtn('back', 'Previous', () => step(-1)),
        h('button', { class: 'chip', onclick: () => zoom(1 / 1.4) }, '−'), h('button', { class: 'chip', onclick: () => zoom(1.4) }, '+'),
        iconBtn('edit', 'Edit', () => edit(path)),
        iconBtn('palette', 'Set as wallpaper', () => guard(async () => { await UI.setWallpaperImage(node.data); toast('Wallpaper updated'); })),
        iconBtn('down', 'Export', () => download(path)),
        iconBtn('trash', 'Delete', () => guard(async () => { if (await confirmDelete(path)) grid(); }))));
  }
  async function edit(path) {
    const source = await guard(() => loadImage(FS.read(path)));
    if (!source) return;
    mode = 'edit';
    let filter = 'None', turns = 0, crop = null;
    const canvas = h('canvas', { style: 'touch-action:none;cursor:crosshair' });
    const g = canvas.getContext('2d');
    let base = null;
    function rebuild() {
      const k = Math.min(1, 1600 / Math.max(source.width, source.height)), w = Math.round(source.width * k), hh = Math.round(source.height * k);
      base = h('canvas', { width: turns % 2 ? hh : w, height: turns % 2 ? w : hh });
      const b = base.getContext('2d');
      b.translate(base.width / 2, base.height / 2); b.rotate(turns * Math.PI / 2); b.drawImage(source, -w / 2, -hh / 2, w, hh);
      applyFilter(base, filter);
      canvas.width = base.width; canvas.height = base.height;
      draw();
    }
    function draw() {
      g.drawImage(base, 0, 0);
      if (!crop) return;
      const { x, y, w, h: hh } = crop;
      g.fillStyle = '#0009';
      g.fillRect(0, 0, canvas.width, y); g.fillRect(0, y + hh, canvas.width, canvas.height - y - hh); g.fillRect(0, y, x, hh); g.fillRect(x + w, y, canvas.width - x - w, hh);
      g.strokeStyle = '#fff'; g.lineWidth = Math.max(2, canvas.width / 200); g.strokeRect(x, y, w, hh);
    }
    const point = e => { const r = canvas.getBoundingClientRect(); return [Math.max(0, Math.min(canvas.width, (e.clientX - r.left) / r.width * canvas.width)), Math.max(0, Math.min(canvas.height, (e.clientY - r.top) / r.height * canvas.height))]; };
    let from = null;
    UI.drag(canvas, {
      start: e => { from = point(e); },
      move: (dx, dy, e) => { const to = point(e); crop = { x: Math.min(from[0], to[0]), y: Math.min(from[1], to[1]), w: Math.abs(to[0] - from[0]), h: Math.abs(to[1] - from[1]) }; draw(); },
      end: () => { if (crop && (crop.w < 8 || crop.h < 8)) { crop = null; draw(); } }
    });
    const strip = h('div', { class: 'center' });
    const paint = () => strip.replaceChildren(...Object.keys(FILTERS).map(f => h('button', { class: 'chip' + (f === filter ? ' on' : ''), onclick: () => { filter = f; rebuild(); paint(); } }, f)));
    const save = () => guard(async () => {
      const r = crop || { x: 0, y: 0, w: base.width, h: base.height };
      const out = h('canvas', { width: Math.round(r.w), height: Math.round(r.h) });
      out.getContext('2d').drawImage(base, r.x, r.y, r.w, r.h, 0, 0, out.width, out.height);
      const name = FS.base(path).replace(/\.\w+$/, '') + '_edit.png';
      const saved = await FS.write(FS.unique(FS.join(FS.parent(path), name)), out.toDataURL('image/png'), 'image/png');
      toast('Saved a copy'); view(saved);
    });
    root.replaceChildren(bar('Edit', () => view(path), h('button', { class: 'btn', onclick: save }, 'Save copy')),
      h('div', { class: 'viewer' }, canvas), h('small', { class: 'muted', style: 'text-align:center;padding-top:6px' }, 'Drag on the picture to crop'), strip,
      h('div', { class: 'center' }, h('button', { class: 'btn tonal', onclick: () => { turns = (turns + 1) % 4; crop = null; rebuild(); } }, 'Rotate'), h('button', { class: 'btn text', onclick: () => { filter = 'None'; turns = 0; crop = null; rebuild(); paint(); } }, 'Reset')));
    paint(); rebuild();
  }
  if (current) view(current); else grid();
  return {
    back() { if (mode === 'edit') { view(current); return true; } if (mode === 'view') { grid(); return true; } return false; },
    resume() { if (mode === 'grid') grid(); else if (!FS.exists(current)) grid(); },
    open: a => view(a.path)
  };
}

/* =================== Calculator =================== */
function evaluate(src, degrees) {
  const tokens = src.match(/\d+\.?\d*(e[+-]?\d+)?|\.\d+|sin|cos|tan|ln|log|√|π|e|[()+\-−×÷*/^%!]/g) || [];
  if (tokens.join('') !== src) throw new Error('Bad expression');
  let i = 0;
  const peek = () => tokens[i], take = () => tokens[i++];
  const rad = v => degrees ? v * Math.PI / 180 : v;
  const FN = { sin: v => Math.sin(rad(v)), cos: v => Math.cos(rad(v)), tan: v => Math.tan(rad(v)), ln: Math.log, log: Math.log10, '√': Math.sqrt };
  function expr() {
    let v = term().v;
    while (['+', '-', '−'].includes(peek())) {
      const op = take(), r = term();
      const amount = r.percent ? v * r.v : r.v; /* 200 + 10% = 220 */
      v = op === '+' ? v + amount : v - amount;
    }
    return v;
  }
  function term() {
    let first = unary(), v = first.v, percent = first.percent;
    for (;;) {
      const t = peek();
      if (['×', '*', '÷', '/'].includes(t)) { take(); const r = unary().v; v = t === '×' || t === '*' ? v * r : v / r; percent = false; }
      else if (t !== undefined && (t === '(' || t === 'π' || t === 'e' || t in FN || /^[\d.]/.test(t))) { v *= unary().v; percent = false; }
      else return { v, percent };
    }
  }
  function unary() {
    if (peek() === '-' || peek() === '−') { take(); const r = unary(); return { v: -r.v, percent: r.percent }; }
    let v = primary(), percent = false;
    while (peek() === '!' || peek() === '%') {
      if (take() === '%') { v /= 100; percent = true; }
      else { if (v < 0 || v > 170 || !Number.isInteger(v)) throw new Error('Bad factorial'); let f = 1; for (let k = 2; k <= v; k++) f *= k; v = f; }
    }
    if (peek() === '^') { take(); v = Math.pow(v, unary().v); percent = false; }
    return { v, percent };
  }
  function primary() {
    const t = take();
    if (t === '(') { const v = expr(); if (peek() === ')') take(); else if (peek() !== undefined) throw new Error('Bad expression'); return v; }
    if (t === 'π') return Math.PI;
    if (t === 'e') return Math.E;
    if (t in FN) return FN[t](primary());
    const n = Number(t);
    if (t === undefined || Number.isNaN(n)) throw new Error('Bad expression');
    return n;
  }
  const result = expr();
  if (i !== tokens.length || !Number.isFinite(result)) throw new Error(Number.isFinite(result) ? 'Bad expression' : 'Cannot compute that');
  return Number(result.toPrecision(12));
}
function calculator(ctx) {
  let expr = '', degrees = ctx.data.get('deg', true), history = ctx.data.get('history', []), done = false;
  const exprEl = h('div', { class: 'expr' }), resEl = h('div', { class: 'res' });
  function show(error) {
    exprEl.textContent = expr || '0';
    let preview = error || '';
    if (!error && expr && !/^-?[\d.]+$/.test(expr)) { try { preview = String(evaluate(expr, degrees)); } catch (e) { preview = ''; } }
    resEl.textContent = preview;
  }
  function input(k) {
    if (k === 'C') expr = '';
    else if (k === '⌫') expr = expr.replace(/(sin|cos|tan|ln|log|√)\($|.$/, '');
    else if (k === '=') {
      if (!expr) return;
      try {
        const v = evaluate(expr, degrees);
        history.unshift(`${expr} = ${v}`); history = history.slice(0, 50); ctx.data.set('history', history);
        expr = String(v); done = true; return show();
      } catch (e) { return show(e.message); }
    } else if (k === '( )') {
      const open = (expr.match(/\(/g) || []).length - (expr.match(/\)/g) || []).length;
      expr += open > 0 && /[\d)πe%!]$/.test(expr) ? ')' : '(';
    } else {
      if (done && /^[\d.π(e]|^(sin|cos|tan|ln|log|√)/.test(k)) expr = '';
      if (k === '.' && /\.\d*$/.test(expr)) return;
      expr += ['sin', 'cos', 'tan', 'ln', 'log', '√'].includes(k) ? k + '(' : k;
    }
    done = false; show();
  }
  const degBtn = h('button', { class: 'chip', onclick: () => { degrees = !degrees; ctx.data.set('deg', degrees); degBtn.textContent = degrees ? 'DEG' : 'RAD'; show(); } }, degrees ? 'DEG' : 'RAD');
  const key = (k, cls) => h('button', { class: cls || '', onclick: () => input(k) }, k);
  ctx.root.append(
    bar('Calculator', null, degBtn, iconBtn('clock', 'History', () => UI.modal(close => [h('h3', {}, 'History'),
      history.length ? h('div', { class: 'list' }, history.map(line => h('button', { class: 'item', onclick: () => { expr = line.split(' = ')[1]; done = true; show(); close(); } }, line))) : h('p', {}, 'No calculations yet'),
      h('div', { class: 'actions' }, h('button', { class: 'btn text', onclick: () => { history = []; ctx.data.set('history', history); close(); } }, 'Clear history'), h('button', { class: 'btn', onclick: () => close() }, 'Close'))]))),
    h('div', { class: 'calc-out' }, exprEl, resEl),
    h('div', { class: 'keys sci' }, ['sin', 'cos', 'tan', 'ln', 'log', '√', '^', 'π', 'e', '!'].map(k => key(k))),
    h('div', { class: 'keys' }, ['C', '( )', '%', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '0', '.', '⌫', '='].map(k => key(k, k === '=' ? 'eq' : /[÷×−+%C]|\( \)/.test(k) ? 'op' : ''))));
  ctx.listen(window, 'keydown', e => {
    const map = { Enter: '=', '=': '=', Backspace: '⌫', Delete: 'C', '*': '×', '/': '÷', '-': '−' };
    const k = map[e.key] || (/^[\d.+()^%!]$/.test(e.key) ? e.key : null);
    if (k) { e.preventDefault(); input(k); }
  });
  show();
  return {};
}

/* =================== Clock (alarms and timer run even when the app is closed) =================== */
const clockData = OS.appData('clock');
let ringing = null;
function ring(title, text, onSnooze) {
  ringing?.();
  OS.notify({ appId: 'clock', title, text });
  document.getElementById('screenoff').style.display = 'none';
  const beep = () => [0, .18, .36].forEach(d => OS.audio.tone(1046, .14, d, 'square', .25));
  beep();
  const loop = setInterval(beep, 1100);
  const el = h('div', { class: 'scrim', style: 'z-index:5' }, h('div', { class: 'dialog', role: 'alertdialog' },
    h('div', { class: 'huge' }, title), h('p', { style: 'text-align:center' }, text),
    h('div', { class: 'center' }, onSnooze ? h('button', { class: 'btn tonal', onclick: () => { stop(); onSnooze(); } }, 'Snooze 5 min') : null, h('button', { class: 'btn', onclick: () => stop() }, 'Stop'))));
  const auto = setTimeout(() => stop(), 120000);
  const stop = ringing = () => { clearInterval(loop); clearTimeout(auto); el.remove(); ringing = null; };
  document.getElementById('overlays').append(el);
}
setInterval(() => {
  if (!OS.ready) return;
  const now = new Date(), stamp = now.toDateString() + now.getHours() + ':' + now.getMinutes(), hm = now.toTimeString().slice(0, 5);
  const alarms = clockData.get('alarms', []);
  let changed = false;
  for (const a of alarms) {
    const snoozed = a.snoozeAt && Date.now() >= a.snoozeAt;
    const due = a.on && a.time === hm && a.last !== stamp && (!a.days.length || a.days.includes(now.getDay()));
    if (!due && !snoozed) continue;
    a.last = stamp; delete a.snoozeAt; changed = true;
    if (!a.days.length) a.on = false;
    ring(a.time, a.label || 'Alarm', () => {
      const all = clockData.get('alarms', []), found = all.find(x => x.id === a.id);
      if (found) { found.snoozeAt = Date.now() + 300000; clockData.set('alarms', all); OS.emit('alarms'); }
    });
  }
  if (changed) { clockData.set('alarms', alarms); OS.emit('alarms'); }
  const timer = clockData.get('timer', null);
  if (timer?.endAt && Date.now() >= timer.endAt) { clockData.set('timer', null); OS.emit('alarms'); ring('Time’s up', 'Timer finished'); }
}, 500);

function clock(ctx) {
  const root = ctx.root;
  let tab = ctx.data.get('tab', 'clock'), live = () => {};
  const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const ZONES = ['America/Los_Angeles', 'America/New_York', 'America/Sao_Paulo', 'Europe/London', 'Europe/Paris', 'Africa/Cairo', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Shanghai', 'Asia/Tokyo', 'Australia/Sydney', 'Pacific/Auckland'];
  const city = z => z.split('/').pop().replace(/_/g, ' ');
  const pad = n => String(Math.floor(n)).padStart(2, '0');
  const span = ms => `${pad(ms / 3600000)}:${pad(ms / 60000 % 60)}:${pad(ms / 1000 % 60)}`;
  const watch = () => ctx.data.get('watch', { start: 0, total: 0, laps: [] });
  const elapsed = w => w.total + (w.start ? Date.now() - w.start : 0);
  const precise = ms => `${pad(ms / 60000)}:${pad(ms / 1000 % 60)}.${pad(ms / 10 % 100)}`;

  function editAlarm(existing) {
    const a = existing ? Object.assign({}, existing) : { id: Date.now(), time: '07:00', label: '', days: [], on: true };
    const time = h('input', { class: 'field', type: 'time', value: a.time, 'aria-label': 'Alarm time' });
    const label = h('input', { class: 'field', placeholder: 'Label', value: a.label });
    const days = h('div', { class: 'chips' });
    const paint = () => days.replaceChildren(...DAYS.map((d, i) => h('button', { class: 'chip' + (a.days.includes(i) ? ' on' : ''), onclick: () => { a.days = a.days.includes(i) ? a.days.filter(x => x !== i) : [...a.days, i]; paint(); } }, d)));
    paint();
    UI.modal(close => [h('h3', {}, existing ? 'Edit alarm' : 'New alarm'), time, label, h('small', { class: 'muted' }, 'Repeat'), days,
      h('div', { class: 'actions' }, h('button', { class: 'btn text', onclick: () => close() }, 'Cancel'), h('button', { class: 'btn', onclick: () => {
        if (!time.value) return toast('Pick a time');
        Object.assign(a, { time: time.value, label: label.value.trim(), on: true }); delete a.last; delete a.snoozeAt;
        const now = new Date();
        if (a.time === now.toTimeString().slice(0, 5)) a.last = now.toDateString() + now.getHours() + ':' + now.getMinutes();
        const all = clockData.get('alarms', []).filter(x => x.id !== a.id);
        clockData.set('alarms', [...all, a].sort((p, q) => p.time.localeCompare(q.time)));
        close(); render();
      } }, 'Save'))]);
  }
  const tabs = {
    clock() {
      const big = h('div', { class: 'huge' }), date = h('div', { style: 'text-align:center' });
      const zones = ctx.data.get('zones', ['Europe/London', 'Asia/Tokyo']);
      const cells = zones.map(() => h('b', {}));
      live = () => {
        const now = new Date();
        big.textContent = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
        date.textContent = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
        zones.forEach((z, i) => { cells[i].textContent = now.toLocaleTimeString([], { timeZone: z, hour: 'numeric', minute: '2-digit' }); });
      };
      return [big, date, h('div', { class: 'center' }, h('button', { class: 'btn tonal', onclick: () => UI.menu('Add city', ZONES.filter(z => !zones.includes(z)).map(z => [city(z), 'clock', () => { ctx.data.set('zones', [...zones, z]); render(); }])) }, 'Add city')),
        list(zones.map((z, i) => row('clock', city(z), null, null, [cells[i], iconBtn('x', 'Remove ' + city(z), () => { ctx.data.set('zones', zones.filter(x => x !== z)); render(); })])))];
    },
    alarm() {
      const alarms = clockData.get('alarms', []);
      live = () => {};
      const update = (id, fn) => { clockData.set('alarms', fn(clockData.get('alarms', []))); render(); };
      return [alarms.length ? list(alarms.map(a => row('clock', h('span', { style: 'font-size:1.8em' }, a.time), [a.label, a.days.length ? a.days.slice().sort().map(d => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]).join(' ') : 'Once', a.snoozeAt ? 'Snoozed' : ''].filter(Boolean).join(' · '), () => editAlarm(a), [
        toggle(a.on, v => update(a.id, all => all.map(x => x.id === a.id ? Object.assign(x, { on: v, last: undefined, snoozeAt: undefined }) : x)), 'Alarm ' + a.time),
        iconBtn('trash', 'Delete alarm', e => { e.stopPropagation(); update(a.id, all => all.filter(x => x.id !== a.id)); })]))) : h('div', { class: 'empty' }, 'No alarms'),
        h('div', { class: 'center' }, h('button', { class: 'btn', onclick: () => editAlarm() }, 'Add alarm')),
        h('p', { class: 'muted', style: 'text-align:center' }, 'Alarms ring while this page is open.')];
    },
    timer() {
      const timer = clockData.get('timer', null);
      const out = h('div', { class: 'huge' });
      const set = t => { clockData.set('timer', t); render(); };
      const start = ms => { OS.audio.get(); set({ endAt: Date.now() + ms }); };
      if (!timer) {
        const fields = ['Hours', 'Minutes', 'Seconds'].map((n, i) => h('input', { class: 'field', type: 'number', min: 0, max: i ? 59 : 99, value: i === 1 ? 5 : 0, 'aria-label': n, style: 'width:80px;text-align:center' }));
        live = () => {};
        return [h('div', { class: 'center', style: 'margin-top:40px' }, fields), h('div', { class: 'center' }, [10, 60, 300, 600].map(s => h('button', { class: 'chip', onclick: () => start(s * 1000) }, s < 60 ? s + ' sec' : s / 60 + ' min'))),
          h('div', { class: 'center' }, h('button', { class: 'btn', onclick: () => { const [a, b, c] = fields.map(f => Math.max(0, +f.value || 0)); const ms = (a * 3600 + b * 60 + c) * 1000; if (ms) start(ms); else toast('Set a duration'); } }, 'Start'))];
      }
      live = () => { out.textContent = span(timer.endAt ? Math.max(0, Math.ceil((timer.endAt - Date.now()) / 1000) * 1000) : Math.ceil(timer.left / 1000) * 1000); };
      return [out, h('div', { class: 'center' },
        h('button', { class: 'btn', onclick: () => timer.endAt ? set({ left: Math.max(1, timer.endAt - Date.now()) }) : start(timer.left) }, timer.endAt ? 'Pause' : 'Resume'),
        h('button', { class: 'btn tonal', onclick: () => set(timer.endAt ? { endAt: timer.endAt + 60000 } : { left: timer.left + 60000 }) }, '+1:00'),
        h('button', { class: 'btn text', onclick: () => set(null) }, 'Reset'))];
    },
    stopwatch() {
      const w = watch(), out = h('div', { class: 'huge' });
      const set = v => { ctx.data.set('watch', v); render(); };
      live = () => { out.textContent = precise(elapsed(w)); };
      return [out, h('div', { class: 'center' },
        h('button', { class: 'btn', onclick: () => set(w.start ? { start: 0, total: elapsed(w), laps: w.laps } : { start: Date.now(), total: w.total, laps: w.laps }) }, w.start ? 'Pause' : 'Start'),
        h('button', { class: 'btn tonal', disabled: !w.start, onclick: () => set(Object.assign(w, { laps: [elapsed(w), ...w.laps] })) }, 'Lap'),
        h('button', { class: 'btn text', onclick: () => set({ start: 0, total: 0, laps: [] }) }, 'Reset')),
        list(w.laps.map((t, i) => row('clock', `Lap ${w.laps.length - i}`, precise(t - (w.laps[i + 1] || 0)), null, h('b', {}, precise(t)))))];
    }
  };
  function render() {
    const body = content(tabs[tab]());
    root.replaceChildren(bar('Clock'), body, h('div', { class: 'tabs' }, Object.keys(tabs).map(t => h('button', { class: t === tab ? 'on' : '', onclick: () => { tab = t; ctx.data.set('tab', t); render(); } }, icon(t === 'alarm' ? 'vol' : 'clock'), t[0].toUpperCase() + t.slice(1)))));
    live();
  }
  const tick = setInterval(() => { if (!root.hidden) live(); }, 50);
  ctx.onCleanup(() => clearInterval(tick));
  ctx.onCleanup(OS.on('alarms', render));
  render();
  return {};
}

/* =================== Notes (plain text files in Documents) =================== */
function notes(ctx) {
  const root = ctx.root, DIR = ROOT + '/Documents';
  let open = null, query = '', flush = async () => {};
  const all = () => FS.walk(DIR).filter(n => n.path.endsWith('.txt')).sort((a, b) => b.mtime - a.mtime);
  const title = p => FS.base(p).replace(/\.txt$/, '');

  function listView() {
    open = null; flush = async () => {};
    const box = h('div');
    const paint = () => {
      const found = all().filter(n => (title(n.path) + ' ' + n.data).toLowerCase().includes(query.toLowerCase()));
      box.replaceChildren(found.length ? list(found.map(n => row('note', title(n.path), n.data.slice(0, 80) || 'Empty note', () => edit(n.path)))) : h('div', { class: 'empty' }, query ? 'No matching notes' : 'No notes yet'));
    };
    root.replaceChildren(bar('Notes', null, iconBtn('plus', 'New note', () => guard(async () => edit(await FS.write(FS.unique(DIR + '/New note.txt'), ''))))),
      content(h('input', { class: 'search', type: 'search', placeholder: 'Search notes', value: query, style: 'margin-bottom:12px', oninput: e => { query = e.target.value; paint(); } }), box));
    paint();
  }
  function edit(path) {
    open = path;
    let timer = 0, chain = Promise.resolve();
    const name = h('input', { class: 'field', value: title(path), 'aria-label': 'Note title' });
    const body = h('textarea', { class: 'editor', value: FS.read(path), placeholder: 'Start typing…', 'aria-label': 'Note text' });
    const state_ = h('small', { class: 'muted', style: 'padding:4px 18px' }, 'Saved to Documents');
    flush = () => {
      clearTimeout(timer);
      return (chain = chain.then(() => guard(async () => {
        if (!FS.exists(open || '')) return;
        const wanted = name.value.trim().replace(/[\/\\]/g, '-');
        if (wanted && wanted !== title(open) && wanted !== '.' && wanted !== '..') {
          const target = FS.unique(FS.join(FS.parent(open), wanted + '.txt'));
          await FS.transfer(open, target); open = target;
        }
        if (FS.read(open) !== body.value) await FS.write(open, body.value);
        state_.textContent = 'Saved to Documents';
      })));
    };
    body.addEventListener('input', () => { state_.textContent = 'Saving…'; clearTimeout(timer); timer = setTimeout(flush, 500); });
    name.addEventListener('change', () => flush());
    root.replaceChildren(
      bar('Note', async () => { await flush(); listView(); },
        iconBtn('down', 'Export', async () => { await flush(); download(open); }),
        iconBtn('trash', 'Delete note', () => guard(async () => { await flush(); if (await confirmDelete(open)) listView(); }))),
      h('div', { style: 'padding:0 14px' }, name), body, state_);
  }
  listView();
  const reveal = async args => { if (!args?.path || !FS.exists(args.path)) return; await flush(); edit(args.path); };
  reveal(ctx.args);
  return {
    open: reveal,
    back() { if (!open) return false; flush().then(listView); return true; },
    pause: () => { flush(); },
    destroy: () => { flush(); },
    resume() { if (!open || !FS.exists(open)) listView(); }
  };
}

/* =================== Browser (iframe based) =================== */
/* The browser is locked to Bing and Wikipedia. index.html also carries a Content-Security-Policy frame-src rule,
   so a page inside the browser cannot navigate anywhere else either. */
const ENGINES = {
  Bing: 'https://www.bing.com/search?q=',
  Wikipedia: 'https://en.wikipedia.org/w/index.php?search='
};
const allowedHost = host => /^(www\.)?bing\.com$/i.test(host) || /^([a-z-]+\.)?wikipedia\.org$/i.test(host);
function allowedUrl(text) {
  try { const u = new URL(text); return u.protocol === 'https:' && !u.username && !u.password && allowedHost(u.hostname) ? u.href : ''; } catch (e) { return ''; }
}
function toAddress(text, engine) {
  text = text.trim();
  if (!text) return '';
  /* a full address is only opened when it is on Bing or Wikipedia; everything else becomes a search */
  const direct = allowedUrl(/^https?:\/\//i.test(text) ? text.replace(/^http:/i, 'https:') : 'https://' + text);
  if (direct && !/\s/.test(text)) return direct;
  return (ENGINES[engine] || ENGINES.Bing) + encodeURIComponent(text);
}
function browser(ctx) {
  const root = ctx.root;
  let engine = ctx.data.get('engine', 'Bing'), marks = ctx.data.get('marks', [
    { url: 'https://www.bing.com/', name: 'Bing' }, { url: 'https://en.wikipedia.org/', name: 'Wikipedia' }
  ]).filter(m => allowedUrl(m.url)), history = ctx.data.get('history', []).filter(allowedUrl);
  if (!ENGINES[engine]) engine = 'Bing';
  let tabs = [], tab = null, awake = true;
  const input = h('input', { class: 'search', placeholder: 'Search or type address', 'aria-label': 'Address bar', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, onfocus: () => input.select() });
  const backBtn = iconBtn('back', 'Page back', () => step(-1)), fwdBtn = iconBtn('back', 'Page forward', () => step(1));
  fwdBtn.firstChild.style.transform = 'scaleX(-1)';
  const starBtn = iconBtn('star', 'Bookmark this page', () => {
    const url = current();
    if (!url) return toast('Open a page first');
    const saved = marks.some(m => m.url === url);
    marks = saved ? marks.filter(m => m.url !== url) : [...marks, { url, name: label(url) }];
    ctx.data.set('marks', marks); toast(saved ? 'Bookmark removed' : 'Bookmarked'); chrome_();
  });
  const stage = h('div', { class: 'web' }), strip = h('div', { class: 'tabstrip' });
  const current = () => tab.stack[tab.at] || '';
  const label = url => { if (!url) return 'New tab'; try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return url; } };
    function chrome_() {
    input.value = current();
    backBtn.disabled = tab.at <= 0; fwdBtn.disabled = tab.at >= tab.stack.length - 1;
    backBtn.style.opacity = backBtn.disabled ? .35 : 1; fwdBtn.style.opacity = fwdBtn.disabled ? .35 : 1;
    starBtn.firstChild.style.fill = marks.some(m => m.url === current()) ? 'currentColor' : 'none';
    strip.replaceChildren(...tabs.map(t => h('button', { class: 'chip' + (t === tab ? ' on' : ''), onclick: () => select(t) }, label(t.stack[t.at]))),
      h('button', { class: 'chip', 'aria-label': 'New tab', onclick: () => newTab() }, '+'),
      ...(tabs.length > 1 ? [h('button', { class: 'chip', 'aria-label': 'Close tab', onclick: closeTab }, '✕ Close')] : []));
  }
  function startPage() {
    return h('div', { class: 'content' },
      h('div', { class: 'huge' }, 'Search'),
      h('form', { onsubmit: e => { e.preventDefault(); go(e.target.q.value); } }, h('input', { class: 'search', name: 'q', placeholder: 'Search ' + engine, 'aria-label': 'Search the web', autocomplete: 'off' })),
      h('div', { class: 'chips', style: 'margin:12px 0 4px;justify-content:center' }, Object.keys(ENGINES).map(n => h('button', { class: 'chip' + (n === engine ? ' on' : ''), onclick: () => { engine = n; ctx.data.set('engine', n); draw(); } }, n + ' search'))),
      h('p', { class: 'muted', style: 'text-align:center;margin:0 0 8px' }, 'Locked to Bing and Wikipedia. Other websites are blocked.'),
      h('h2', {}, 'Bookmarks'),
      marks.length ? list(marks.map(m => row('globe', m.name, m.url, () => go(m.url), iconBtn('x', 'Remove bookmark ' + m.name, e => { e.stopPropagation(); marks = marks.filter(x => x !== m); ctx.data.set('marks', marks); draw(); })))) : h('p', { class: 'muted' }, 'No bookmarks yet'),
      history.length ? h('h2', {}, 'History') : null,
      history.length ? list(history.slice(0, 15).map(u => row('clock', label(u), u, () => go(u)))) : null,
      history.length ? h('button', { class: 'btn text', onclick: () => { history = []; ctx.data.set('history', history); draw(); } }, 'Clear history') : null);
  }
  /* Each tab keeps its own element, so switching tabs does not reload pages. */
  function draw() {
    const url = current();
    let body;
    if (!url) body = startPage();
    else if (!OS.online()) body = h('div', { class: 'empty' }, 'You’re offline. Turn on Wi-Fi, then tap reload.');
    else if (!allowedUrl(url)) body = h('div', { class: 'empty' }, 'This browser only opens Bing and Wikipedia.');
    else body = [
      h('div', { class: 'note' }, h('span', {}, 'Only Bing and Wikipedia pages can be shown. Links to other sites are blocked.')),
      h('iframe', { src: url, title: 'Web page', referrerPolicy: 'no-referrer', sandbox: 'allow-scripts allow-same-origin allow-forms' })];
    tab.el.replaceChildren(...[body].flat());
    chrome_();
  }
  function go(text) {
    const url = toAddress(text, engine);
    if (!url) return toast('Type something to search');
    tab.stack = [...tab.stack.slice(0, tab.at + 1), url]; tab.at = tab.stack.length - 1;
    history = [url, ...history.filter(u => u !== url)].slice(0, 50); ctx.data.set('history', history);
    input.blur(); draw();
  }
  function step(d) { const n = tab.at + d; if (n >= 0 && n < tab.stack.length) { tab.at = n; draw(); } }
  function select(t) { tab = t; tabs.forEach(x => { x.el.hidden = x !== t; }); chrome_(); }
  function newTab() {
    if (tabs.length >= 6) return toast('Close a tab first (limit 6)');
    const t = { stack: [''], at: 0, el: h('div', { class: 'web' }) };
    tabs.push(t); stage.append(t.el); select(t); draw();
  }
  function closeTab() {
    const i = tabs.indexOf(tab);
    tab.el.remove(); tabs.splice(i, 1);
    select(tabs[Math.max(0, i - 1)]);
  }
  root.append(
    h('div', { class: 'omnibox' }, backBtn, fwdBtn,
      h('form', { onsubmit: e => { e.preventDefault(); go(input.value); } }, input),
      iconBtn('flip', 'Reload', () => draw()), starBtn, iconBtn('house', 'Start page', () => { if (current()) { tab.stack = [...tab.stack.slice(0, tab.at + 1), '']; tab.at++; } draw(); })),
    strip, stage);
  newTab();
  /* clicks inside a framed page are invisible to the OS, so don't time out while reading */
  const wake = setInterval(() => ctx.keepAwake(awake && !!current()), 1000);
  ctx.onCleanup(() => clearInterval(wake));
  return {
    pause() { awake = false; ctx.keepAwake(false); },
    resume() { awake = true; },
    back() { if (tab.at > 0) { step(-1); return true; } return false; }
  };
}

/* =================== App Store =================== */
function appstore(ctx) {
  const root = ctx.root;
  let catalog = null, detail = null, busy = null, prog = 0;
  const bar_ = (f, label) => h('div', { class: 'progress' + (f == null ? ' indeterminate' : ''), role: 'progressbar', 'aria-label': label || 'Progress', 'aria-valuenow': f == null ? undefined : Math.round(f * 100) }, h('i', { style: f == null ? '' : `width:${Math.round(f * 100)}%` }));
  const sideloaded = () => Object.entries(state.installed).map(([name, r]) => Object.assign({ name }, r));
  let remote = [], remoteInfo = '';
  const entries = () => {
    const all = [...catalog, ...remote.filter(r => !catalog.some(c => c.name === r.name))];
    return [...all, ...sideloaded().filter(s => !all.some(c => c.name === s.name))];
  };
  const shown = e => e.title || e.name;
  const outdated = e => state.installed[e.name] && (e.source === 'github'
    ? e.sha && state.installed[e.name].sha !== e.sha
    : e.config && e.config.version && state.installed[e.name].config && state.installed[e.name].config.version !== e.config.version && catalog && catalog.some(c => c.name === e.name));
  const updatable = () => entries().filter(outdated);
  let updateMsg = '', updAll = null;
  async function checkUpdates() {
    updateMsg = 'Checking for updates…'; render();
    await loadRemote(true);
    const n = updatable().length;
    updateMsg = n ? `${n} update${n === 1 ? '' : 's'} available` : `All ${Object.keys(state.installed).length} installed apps are up to date`;
    render();
  }
  async function updateAll() {
    const list = updatable();
    if (!list.length) return;
    if (list.some(e => e.source === 'github') && !(await UI.confirm(`Update ${list.length} app${list.length === 1 ? '' : 's'}?`, 'Apps from GitHub run code with full access to this OS. Only update apps you trust.', 'Update all'))) return;
    for (let i = 0; i < list.length; i++) {
      updAll = { i: i + 1, n: list.length }; busy = list[i].name; prog = null; progLabel = `Updating ${shown(list[i])} (${i + 1} of ${list.length})`; render();
      try { await (list[i].source === 'github' ? OS.github.install(list[i], (d, t) => { prog = t ? d / t : null; paintProgress(); }) : OS.store.install(list[i])); }
      catch (e) { toast(`${shown(list[i])}: ${e.message}`); }
    }
    updAll = null; busy = null; updateMsg = 'All apps are up to date'; render(); toast('Apps updated');
  }

  async function install(entry) {
    if (!OS.online()) return toast('You’re offline. Turn on Wi-Fi to install apps.');
    if (entry.source === 'github' && !(await UI.confirm(`${state.installed[entry.name] ? 'Update' : 'Install'} “${shown(entry)}” from GitHub?`, 'It is saved on this device so it runs offline. Apps run code with full access to this OS. Only install apps you trust.', state.installed[entry.name] ? 'Update' : 'Install'))) return;
    busy = entry.name; prog = null; render();
    await guard(() => entry.source === 'github' ? OS.github.install(entry, (done, total, what) => { prog = total ? done / total : null; progLabel = what; paintProgress(); }) : OS.store.install(entry));
    busy = null; render();
  }
  let progLabel = '';
  function paintProgress() { document.querySelectorAll('[data-prog]').forEach(el => el.replaceWith(progressNode())); }
  const progressNode = () => { const n = h('div', { 'data-prog': '1', class: 'progwrap' }, bar_(prog), h('small', {}, progLabel || 'Installing…')); return n; };
  function buttons(e) {
    const installed = !!state.installed[e.name];
    if (busy === e.name) return h('button', { class: 'btn', disabled: true }, prog == null ? 'Installing…' : Math.round(prog * 100) + '%');
    if (!installed) return h('button', { class: 'btn', onclick: ev => { ev.stopPropagation(); install(e); } }, 'Install');
    if (outdated(e)) return h('button', { class: 'btn', onclick: ev => { ev.stopPropagation(); install(e); } }, 'Update');
    return h('button', { class: 'btn tonal', onclick: ev => { ev.stopPropagation(); OS.launch('store:' + e.name); } }, 'Open');
  }
  const art = e => UI.artFor(e.name, e.icon);
  /* An app joins every category whose keywords appear in its name, category or description. */
  const CATEGORIES = {
    Games: 'game games play arcade puzzle shooter chess score level enemy racing',
    Math: 'math calculator calculate numbers arithmetic equation algebra tiles merge',
    Art: 'art draw paint pixel sketch design canvas color colour drawing',
    Music: 'music audio sound synth song sing drum bass instrument',
    Tools: 'tool tools utility converter editor manage organize',
    Productivity: 'notes todo task planner calendar habit productivity schedule',
    Education: 'learn learning study quiz education teach lesson',
    Internet: 'web browser internet online search network'
  };
  const CAT_ICON = { Games: '🎮', Math: '🧮', Art: '🎨', Music: '🎵', Tools: '🛠️', Productivity: '✅', Education: '📚', Internet: '🌐', Other: '📦' };
  const words = text => text.toLowerCase().match(/[a-z0-9]+/g) || [];
  const catCache = new Map();
  const categoriesOf = e => {
    const key = e.name + '|' + (e.config.category || '') + '|' + e.description;
    if (catCache.has(key)) return catCache.get(key);
    const found = new Set(words(`${e.name} ${e.config.category || ''} ${e.description}`));
    const out = Object.entries(CATEGORIES).filter(([, kw]) => kw.split(' ').some(k => found.has(k))).map(([c]) => c);
    const r = out.length ? out : ['Other']; catCache.set(key, r); return r;
  };
  const isGame = e => categoriesOf(e).includes('Games');
  const hueOf = str => [...str].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 11);
  const tagline = e => { const t = (e.description || '').replace(/\s+/g, ' ').trim(); const m = t.match(/^.{20,90}?[.!?](\s|$)/); return m ? m[0].trim() : t.slice(0, 90); };
  const SORTS = { rec: ['Recommended', null], az: ['A to Z', (a, b) => shown(a).localeCompare(shown(b))], za: ['Z to A', (a, b) => shown(b).localeCompare(shown(a))],
    cat: ['Category', (a, b) => categoriesOf(a)[0].localeCompare(categoriesOf(b)[0]) || shown(a).localeCompare(shown(b))],
    new: ['Not installed first', (a, b) => (!!state.installed[a.name] - !!state.installed[b.name]) || shown(a).localeCompare(shown(b))] };
  let sort = 'rec', query = '', nav = [{ t: 'tab', id: 'home' }], lastKey = '', scrollMem = {};
  const view = () => nav[nav.length - 1];
  const go = v => { nav.push(v); render(); };
  const tab = id => { nav = [{ t: 'tab', id }]; query = ''; render(); };
  const sorted = list => { const f = SORTS[sort][1]; return f ? [...list].sort(f) : list; };
  const rank = list => [...list].sort((a, b) => (b.source === 'github') - (a.source === 'github') || shown(a).localeCompare(shown(b)));
  const searchHits = () => {
    const q = words(query);
    return entries().map(e => { const name = shown(e).toLowerCase(), hay = `${name} ${e.name} ${e.config.category || ''} ${e.description} ${categoriesOf(e).join(' ')}`.toLowerCase();
      return q.every(w => hay.includes(w)) ? [e, (name.startsWith(q[0]) ? 0 : name.includes(q[0]) ? 1 : 2)] : null; }).filter(Boolean).sort((a, b) => a[1] - b[1]).map(x => x[0]);
  };
  const uniq = list => list.filter((x, i, a) => a.indexOf(x) === i);
  /* ----- building blocks ----- */
  const status = e => busy === e.name ? 'Installing…' : !state.installed[e.name] ? '' : outdated(e) ? 'Update available' : 'Installed';
  const tile = e => h('button', { class: 'ps-tile', onclick: () => go({ t: 'app', name: e.name }) }, art(e), h('b', {}, shown(e)), h('small', {}, status(e) || categoriesOf(e)[0]));
  const rowFor = e => h('div', { class: 'ps-row', onclick: () => go({ t: 'app', name: e.name }) }, art(e),
    h('div', { class: 'grow' }, h('b', {}, shown(e)), h('small', {}, [categoriesOf(e)[0], e.source === 'github' ? 'GitHub' : '', status(e)].filter(Boolean).join(' · ')),
      busy === e.name ? progressNode() : h('span', { class: 'tag' }, tagline(e))), buttons(e));
  const section = (title, items, more) => items.length ? h('section', { class: 'ps-sec' }, h('div', { class: 'ps-sh' }, h('h2', {}, title), more ? h('button', { class: 'btn text', onclick: more }, 'See all') : null), h('div', { class: 'ps-hscroll' }, items.slice(0, 14).map(tile))) : null;
  const seeAll = (title, items) => () => go({ t: 'list', title, ids: items.map(x => x.name) });
  const hero = items => items.length ? h('div', { class: 'ps-hero' }, items.map(e => { const hu = hueOf(e.name), big = art(e);
    return h('div', { class: 'ps-feat', style: `--h:${hu}`, onclick: () => go({ t: 'app', name: e.name }) }, h('div', { class: 'ps-ft' }, h('small', {}, e.source === 'github' ? 'FEATURED · NEW' : 'FEATURED'), h('b', {}, shown(e)), h('span', {}, tagline(e)), buttons(e)), big); })) : null;
  const catTiles = () => h('section', { class: 'ps-sec' }, h('div', { class: 'ps-sh' }, h('h2', {}, 'Browse by category')), h('div', { class: 'ps-cats' },
    [...Object.keys(CATEGORIES), 'Other'].filter(c => entries().some(x => categoriesOf(x).includes(c))).map(c => h('button', { class: 'ps-cat', style: `--h:${hueOf(c)}`, onclick: () => go({ t: 'cat', cat: c }) }, h('span', {}, CAT_ICON[c]), c, h('small', {}, entries().filter(x => categoriesOf(x).includes(c)).length + ' apps')))));
  const sortChips = () => h('div', { class: 'chips nowrap ps-sort' }, h('small', { class: 'muted' }, 'Sort'), Object.entries(SORTS).map(([k, [l]]) => h('button', { class: 'chip' + (k === sort ? ' on' : ''), onclick: () => { sort = k; render(); } }, l)));
  const listPage = (items, empty) => [sortChips(), items.length ? h('div', { class: 'ps-list' }, sorted(items).map(rowFor)) : h('div', { class: 'empty' }, empty || 'No apps here yet')];
  /* ----- pages ----- */
  function homePage(filter, label) {
    const all = entries().filter(filter), fresh = rank(all).filter(x => !state.installed[x.name]);
    const featured = (fresh.length >= 3 ? fresh : rank(all)).slice(0, 5);
    const rest = all.filter(x => !featured.includes(x));
    const games = all.filter(isGame), gh = rank(all.filter(x => x.source === 'github'));
    const mk = c => all.filter(x => categoriesOf(x).includes(c));
    const tools = uniq([...mk('Tools'), ...mk('Productivity')]), learn = uniq([...mk('Education'), ...mk('Art'), ...mk('Music'), ...mk('Math')]);
    return [hero(featured),
      label === 'Games' ? section('Popular games', games, seeAll('All games', games)) : section('Top picks for you', rest, seeAll('All apps', all)),
      gh.length ? section('New from GitHub', gh, seeAll('New from GitHub', gh)) : null,
      label !== 'Games' ? section('Games to play', games, seeAll('Games', games)) : null,
      section('Tools and productivity', tools, seeAll('Tools and productivity', tools)),
      section('Learn and create', learn, seeAll('Learn and create', learn)),
      label !== 'Games' ? catTiles() : null,
      h('section', { class: 'ps-sec' }, h('div', { class: 'ps-sh' }, h('h2', {}, label === 'Games' ? 'All games' : 'All apps')), ...listPage(all))];
  }
  function libraryPage() {
    const mine = entries().filter(x => state.installed[x.name]), ups = updatable();
    return [h('div', { class: 'ps-upd' }, h('div', { class: 'grow' }, h('b', {}, ups.length ? `${ups.length} update${ups.length === 1 ? '' : 's'} available` : 'Everything is up to date'), h('small', {}, updateMsg || `${mine.length} app${mine.length === 1 ? '' : 's'} installed`)),
      h('button', { class: 'btn tonal', disabled: !!updAll, onclick: checkUpdates }, 'Check'), ups.length ? h('button', { class: 'btn', disabled: !!updAll, onclick: updateAll }, 'Update all') : null),
      updAll ? progressNode() : null,
      ups.length ? h('section', { class: 'ps-sec' }, h('div', { class: 'ps-sh' }, h('h2', {}, 'Updates')), h('div', { class: 'ps-list' }, ups.map(rowFor))) : null,
      h('section', { class: 'ps-sec' }, h('div', { class: 'ps-sh' }, h('h2', {}, 'Installed')), ...listPage(mine, 'Nothing installed yet. Browse the store to get apps.'))];
  }
  function detailPage(e) {
    const hu = hueOf(e.name), big = art(e), inst = !!state.installed[e.name], cats = categoriesOf(e);
    const similar = entries().filter(x => x.name !== e.name && categoriesOf(x).some(c => cats.includes(c)));
    return [h('div', { class: 'ps-dhead', style: `--h:${hu}` }, big, h('div', { class: 'grow' }, h('h2', {}, shown(e)), h('small', {}, e.source === 'github' ? 'SAMSOFT community · GitHub' : 'Arnold OS Store'), h('small', {}, status(e) || 'Free'))),
      busy === e.name ? progressNode() : null,
      h('div', { class: 'ps-actions' }, buttons(e), inst ? h('button', { class: 'btn text', onclick: async () => { if (await UI.confirm(`Uninstall ${shown(e)}?`, '', 'Uninstall')) { OS.store.uninstall(e.name); render(); } } }, 'Uninstall') : null),
      h('div', { class: 'ps-stats' }, h('div', {}, h('b', {}, cats[0]), h('small', {}, 'Category')), h('div', {}, h('b', {}, e.config.version || '1.0'), h('small', {}, 'Version')), h('div', {}, h('b', {}, e.source === 'github' ? 'GitHub' : 'Built in'), h('small', {}, 'Source')), h('div', {}, h('b', {}, (e.config.permissions || []).length), h('small', {}, 'Permissions'))),
      h('section', { class: 'ps-sec' }, h('div', { class: 'ps-sh' }, h('h2', {}, 'About this app')), h('p', { class: 'ps-about' }, e.description)),
      (e.config.permissions || []).length ? h('section', { class: 'ps-sec' }, h('div', { class: 'ps-sh' }, h('h2', {}, 'This app can')), list((e.config.permissions || []).map(p => row('lock', p, OS.PERMS[p] || p)))) : null,
      section('You might also like', similar, null)];
  }
  function render() {
    if (!catalog) { root.replaceChildren(bar('App Store'), h('div', { class: 'ps-body' }, h('div', { class: 'ps-skel big' }), ...[1, 2, 3, 4].map(() => h('div', { class: 'ps-skel' })))); return; }
    const v = view(), searching = query.trim().length > 0;
    const key = searching ? 'q' : JSON.stringify(v) + sort;
    const keep = scrollMem.key === key ? scrollMem.top : 0;
    const e = v.t === 'app' && entries().find(x => x.name === v.name);
    let body, title = 'App Store';
    if (searching) { const hits = searchHits(); body = [h('p', { class: 'muted', style: 'padding:0 6px' }, `${hits.length} result${hits.length === 1 ? '' : 's'} for “${query.trim()}”`), hits.length ? h('div', { class: 'ps-list' }, hits.map(rowFor)) : h('div', { class: 'empty' }, 'No apps match. Try another word.')]; }
    else if (v.t === 'app') { if (!e) { nav.pop(); return render(); } title = shown(e); body = detailPage(e); }
    else if (v.t === 'cat') { title = v.cat; body = listPage(entries().filter(x => categoriesOf(x).includes(v.cat))); }
    else if (v.t === 'list') { title = v.title; body = listPage(entries().filter(x => v.ids.includes(x.name))); }
    else if (v.id === 'games') body = homePage(isGame, 'Games');
    else if (v.id === 'apps') body = homePage(x => !isGame(x), 'Apps');
    else if (v.id === 'library') body = libraryPage();
    else body = homePage(() => true, 'All');
    const showTabs = v.t === 'tab' || searching, onBack = searching ? () => { query = ''; render(); } : nav.length > 1 ? () => { nav.pop(); render(); } : null;
    const installFolder = iconBtn('folder', 'Install an app folder from this device', () => guard(async () => {
      const picked = await UI.pickFiles('', { folder: true, multiple: true });
      if (!picked.length) return;
      const entry = await OS.store.fromFolder(picked);
      if (OS.apps.has('store:' + entry.name)) throw new Error(entry.name + ' is already installed. Uninstall it first.');
      if (await UI.confirm(`Install “${entry.name}”?`, 'Sideloaded code runs with full access to this web OS. Only install folders you trust.', 'Install')) { await OS.store.install(entry); render(); }
    }));
    const top = h('div', { class: 'storehead ps-head' }, OS.online() ? null : h('p', { class: 'muted' }, 'Offline: installing is paused.'),
      v.t === 'app' && !searching ? null : h('input', { class: 'search', type: 'search', placeholder: 'Search apps and games', 'aria-label': 'Search the store', value: query, oninput: ev => { query = ev.target.value; render(); const i = root.querySelector('.ps-head .search'); if (i) { i.focus(); i.setSelectionRange(query.length, query.length); } } }),
      showTabs ? h('div', { class: 'ps-tabs', role: 'tablist' }, [['home', 'For you'], ['games', 'Games'], ['apps', 'Apps'], ['library', 'My apps' + (updatable().length ? ` (${updatable().length})` : '')]].map(([id, l]) => h('button', { role: 'tab', class: 'ps-tab' + (!searching && v.t === 'tab' && v.id === id ? ' on' : ''), onclick: () => tab(id) }, l))) : null,
      remoteInfo && v.t === 'tab' && v.id === 'home' && !searching ? h('small', { class: 'muted ps-info' }, remoteInfo, ' ', h('button', { class: 'btn text', style: 'padding:2px 6px', onclick: () => loadRemote(true) }, 'Refresh')) : null);
    const bodyEl = h('div', { class: 'ps-body' + (lastKey !== key ? ' enter' : '') }, body);
    root.replaceChildren(bar(searching ? 'Search' : title, onBack, v.t === 'app' && !searching ? null : installFolder), top, bodyEl);
    bodyEl.scrollTop = keep; lastKey = key;
    bodyEl.addEventListener('scroll', () => { scrollMem = { key, top: bodyEl.scrollTop }; }, { passive: true });
  }
  ctx.onCleanup(OS.on('apps', () => render()));
  ctx.onCleanup(OS.on('settings', k => { if (k === 'wifi' || k === 'airplane') render(); }));
  render();
  async function loadRemote(force) {
    if (!OS.github) return;
    remoteInfo = 'Checking GitHub for apps…'; if (catalog) render();
    const r = await OS.github.list(force);
    remote = r.items;
    remoteInfo = r.error ? `GitHub apps: ${r.error}${r.items.length ? ' Showing the saved list.' : ''}` : `${r.items.length} app${r.items.length === 1 ? '' : 's'} on GitHub`;
    if (catalog) render();
  }
  OS.store.discover().then(found => { catalog = found; render(); loadRemote(false); });
  return { back() { if (query.trim()) { query = ''; render(); return true; } if (nav.length > 1) { nav.pop(); render(); return true; } return false; } };
}

OS.kit = { bar, content, list, row, bytes, download, confirmDelete, readAsDataURL };

/* ---------- registration ---------- */
[
  ['settings', 'Settings', 'gear', 215, settings], ['files', 'Files', 'folder', 205, files], ['camera', 'Camera', 'camera', 350, camera, ['camera']],
  ['gallery', 'Gallery', 'image', 280, gallery], ['calculator', 'Calculator', 'calc', 160, calculator], ['clock', 'Clock', 'clock', 235, clock],
  ['notes', 'Notes', 'note', 38, notes], ['browser', 'Browser', 'globe', 195, browser], ['appstore', 'App Store', 'bag', 130, appstore]
].forEach(([id, name, glyph, hue, mount, permissions = []]) => OS.registerSystemApp({ id, name, glyph, hue, mount, permissions }));
})();
