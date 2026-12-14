/* ui.js - theming, status bar, shade, lock screen, home, drawer, navigation, dialogs */
'use strict';
(() => {
const { state, fs: FS, ROOT } = OS;
const $ = id => document.getElementById(id);
const device = $('device');
const UI = OS.ui = {};

/* ---------- DOM helpers ---------- */
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') el.style.cssText = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(Infinity).filter(k => k !== null && k !== undefined && k !== false));
  return el;
}
const PATHS = {
  back: 'M19 12H5M11 6l-6 6 6 6', x: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', check: 'M5 12l5 5 9-10', up: 'M6 15l6-6 6 6',
  wifi: 'M2 9a15 15 0 0120 0M5 13a10 10 0 0114 0M8.5 16.5a5 5 0 017 0M12 20h.01', bt: 'M7 7l10 10-5 5V2l5 5L7 17',
  plane: 'M10 4a2 2 0 014 0v5l8 5v2l-8-2.5V19l3 2v1l-5-1-5 1v-1l3-2v-5.5L2 16v-2l8-5z', moon: 'M21 13A9 9 0 1111 3a7 7 0 0010 10z',
  dnd: 'M12 3a9 9 0 100 18 9 9 0 000-18zM8 12h8', sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5',
  vol: 'M4 9v6h4l5 5V4L8 9zM16 9a4 4 0 010 6M19 6a8 8 0 010 12', lock: 'M6 11h12v10H6zM8 11V7a4 4 0 018 0v4', power: 'M12 3v9M7 6a8 8 0 1010 0',
  gear: 'M12 9a3 3 0 100 6 3 3 0 000-6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2M12 5a7 7 0 100 14 7 7 0 000-14z',
  folder: 'M3 6h6l2 2h10v11H3z', file: 'M6 3h8l5 5v13H6zM14 3v5h5', image: 'M3 5h18v14H3zM3 17l5-5 4 4 3-3 6 6M15.5 9.5h.01',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 100 7 3.5 3.5 0 000-7z', calc: 'M5 3h14v18H5zM8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l4 2', note: 'M5 3h14v18H5zM8 8h8M8 12h8M8 16h5', bag: 'M5 8h14l-1 13H6zM9 8V6a3 3 0 016 0v2',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14', more: 'M12 5h.01M12 12h.01M12 19h.01', down: 'M12 3v12M7 10l5 5 5-5M5 21h14', upload: 'M12 16V4M7 9l5-5 5 5M5 21h14',
  info: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v6M12 7h.01', edit: 'M4 20l4-1L20 7l-3-3L5 16z', flip: 'M4 8a8 8 0 0114-2l2 2M20 3v5h-5M20 16a8 8 0 01-14 2l-2-2M4 21v-5h5',
  palette: 'M12 3a9 9 0 100 18c2 0 2-2 1-3s0-3 2-3h3c2 0 3-1 3-3 0-5-4-9-9-9zM7.5 11h.01M10 7.5h.01M15 7.5h.01', storage: 'M4 5h16v5H4zM4 14h16v5H4zM8 7.5h.01M8 16.5h.01',
  house: 'M3 11l9-8 9 8M5 10v11h14V10', globe: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18', star: 'M12 3l2.7 5.8 6.3.7-4.7 4.3 1.3 6.2L12 16.8 6.4 20l1.3-6.2L3 9.5l6.3-.7z',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5',
  apps: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', display: 'M3 4h18v13H3zM8 21h8M12 17v4', home: 'M12 6a6 6 0 100 12 6 6 0 000-12z', square: 'M6 6h12v12H6z', tri: 'M16 5v14L6 12z',
  battery: 'M7 6h10v15H7zM10 3h4v3'
};
function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', PATHS[name] || PATHS.apps);
  s.append(p);
  return s;
}
const iconBtn = (name, label, onclick) => h('button', { class: 'ib', title: label, 'aria-label': label, onclick }, icon(name));
const toggle = (on, onchange, label) => h('button', { class: 'switch' + (on ? ' on' : ''), role: 'switch', 'aria-checked': String(!!on), 'aria-label': label || 'toggle', onclick: e => { e.stopPropagation(); onchange(!e.currentTarget.classList.contains('on')); } });

/* ---------- app icons ---------- */
const hue = s => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
function drawIcon(name, glyph, color) {
  const c = h('canvas', { width: 128, height: 128 }), g = c.getContext('2d');
  const base = color ?? hue(name), grad = g.createLinearGradient(0, 0, 128, 128);
  grad.addColorStop(0, `hsl(${base},70%,58%)`); grad.addColorStop(1, `hsl(${(base + 40) % 360},70%,38%)`);
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = g.fillStyle = '#fff';
  if (glyph) {
    g.translate(28, 28); g.scale(3, 3); g.lineWidth = 2; g.lineCap = g.lineJoin = 'round';
    g.stroke(new Path2D(PATHS[glyph]));
  } else {
    g.font = '600 54px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase(), 64, 68);
  }
  return c;
}
function artFor(name, src) {
  const box = h('div', { class: 'art' });
  const img = h('img', { alt: '', draggable: false, onerror: () => img.replaceWith(drawIcon(name)) });
  img.src = src || `appstore/apps/${encodeURIComponent(name)}/icon.png`;
  box.append(img);
  return box;
}
function appArt(id) {
  const app = OS.apps.get(id);
  if (!app) return h('div', { class: 'art' }, drawIcon('?'));
  if (app.iconSrc) { const a = artFor(app.name, app.iconSrc); if (state.themedIcons) a.classList.add('themed-image'); return a; }
  if (app.system) return state.themedIcons ? h('div', { class: 'art themed' }, icon(app.glyph)) : h('div', { class: 'art' }, drawIcon(app.name, app.glyph, app.hue));
  const art = artFor(app.name, app.record.icon);
  if (state.themedIcons) art.classList.add('themed-image');
  return art;
}

/* ---------- gestures ---------- */
function drag(el, { start, move, end }) {
  el.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    const x = e.clientX, y = e.clientY, t = Date.now();
    if (start && start(e) === false) return;
    let moved = false;
    device.classList.add('gesturing');
    const mv = ev => {
      if (ev.pointerId !== e.pointerId) return;
      if (Math.hypot(ev.clientX - x, ev.clientY - y) > 8) moved = true;
      if (moved) move?.(ev.clientX - x, ev.clientY - y, ev);
    };
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      device.classList.remove('gesturing');
      if (moved) {
        const eat = c => { c.stopPropagation(); c.preventDefault(); };
        addEventListener('click', eat, true); setTimeout(() => removeEventListener('click', eat, true), 60);
      }
      end?.(ev.type === 'pointercancel' ? 0 : ev.clientX - x, ev.type === 'pointercancel' ? 0 : ev.clientY - y, ev, Date.now() - t, moved);
    };
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  });
}

/* ---------- dialogs and toasts ---------- */
const stack = [];
function modal(build, sheet) {
  return new Promise(resolve => {
    const scrim = h('div', { class: 'scrim' + (sheet ? ' sheet' : '') });
    const close = value => {
      const i = stack.indexOf(close);
      if (i < 0) return;
      stack.splice(i, 1); scrim.classList.add('out'); setTimeout(() => scrim.remove(), 200); resolve(value === undefined ? null : value);
    };
    stack.push(close);
    scrim.append(h('div', { class: 'dialog', role: 'dialog' }, build(close)));
    scrim.addEventListener('click', e => { if (e.target === scrim) close(null); });
    $('overlays').append(scrim);
    scrim.querySelector('input,textarea')?.focus();
  });
}
UI.modal = modal;
UI.confirm = (title, text, ok = 'OK', cancel = 'Cancel') => modal(close => [
  h('h3', {}, title), text ? h('p', {}, text) : null,
  h('div', { class: 'actions' }, cancel ? h('button', { class: 'btn text', onclick: () => close(false) }, cancel) : null, h('button', { class: 'btn', onclick: () => close(true) }, ok))
]);
UI.prompt = (title, value = '', type = 'text') => modal(close => {
  const input = h('input', { class: 'field', type, value, 'aria-label': title });
  return h('form', { class: 'dialog', style: 'padding:0', onsubmit: e => { e.preventDefault(); close(input.value); } },
    h('h3', {}, title), input,
    h('div', { class: 'actions' }, h('button', { class: 'btn text', type: 'button', onclick: () => close(null) }, 'Cancel'), h('button', { class: 'btn' }, 'OK')));
});
UI.menu = (title, items) => modal(close => [
  title ? h('h2', { style: 'margin:4px 16px 10px' }, title) : null,
  items.filter(Boolean).map(([label, glyph, fn]) => h('button', { class: 'item', onclick: () => { close(); fn(); } }, icon(glyph), h('span', { class: 'grow' }, label)))
], true);
UI.toast = msg => {
  const t = h('div', { class: 'toast', role: 'status' }, msg);
  $('toasts').append(t);
  setTimeout(() => t.remove(), 2600);
};
UI.guard = async fn => { try { return await fn(); } catch (e) { console.error(e); UI.toast(e.message || 'Something went wrong'); } };
UI.pickFiles = (accept, opts = {}) => new Promise(resolve => {
  const input = h('input', { type: 'file', accept, multiple: !!opts.multiple, hidden: true });
  if (opts.folder) input.webkitdirectory = true;
  input.addEventListener('change', () => { resolve([...input.files]); input.remove(); });
  input.addEventListener('cancel', () => { resolve([]); input.remove(); });
  device.append(input);
  input.click();
});

/* ---------- Material You theme ---------- */
const ACCENTS = { ocean: 212, violet: 265, rose: 340, ember: 18, forest: 140, gold: 45 };
const WALLS = {
  blobs: { hue: 255, bg: ['#1d1b4b', '#6d4c9f'] }, waves: { hue: 195, bg: ['#04364a', '#2a9d8f'] }, dunes: { hue: 18, bg: ['#ffb36b', '#7b2d43'] },
  aurora: { hue: 145, bg: ['#020617', '#0f3d3e'] }, bloom: { hue: 340, bg: ['#ffd6e0', '#b84a7b'] }, grid: { hue: 275, bg: ['#12002b', '#3a0f5c'] }
};
function paintWallpaper(c, kind) {
  const g = c.getContext('2d'), W = c.width, H = c.height, w = WALLS[kind] || WALLS.blobs;
  let seed = hue(kind) + 1;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, w.bg[0]); grad.addColorStop(1, w.bg[1]);
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  const circle = (x, y, r, color) => { g.fillStyle = color; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  if (kind === 'waves' || kind === 'dunes') {
    if (kind === 'dunes') circle(W * .68, H * .26, W * .2, '#ffe9b0');
    for (let i = 0; i < 6; i++) {
      g.fillStyle = `hsla(${w.hue + i * 5},60%,${58 - i * 8}%,.85)`;
      g.beginPath(); g.moveTo(0, H);
      for (let x = 0; x <= W; x += W / 40) g.lineTo(x, H * (.42 + i * .095) + Math.sin(x / W * (kind === 'dunes' ? 4 : 9) + i * 1.7) * H * .04);
      g.lineTo(W, H); g.fill();
    }
  } else if (kind === 'aurora') {
    for (let i = 0; i < 160; i++) circle(rnd() * W, rnd() * H, rnd() * 1.6, '#ffffffaa');
    for (let x = 0; x < W; x += 4) {
      const y = H * .3 + Math.sin(x / W * 7) * H * .08, a = g.createLinearGradient(0, y - H * .16, 0, y + H * .2);
      a.addColorStop(0, '#0000'); a.addColorStop(.5, `hsla(${130 + x / W * 80},90%,60%,.4)`); a.addColorStop(1, '#0000');
      g.fillStyle = a; g.fillRect(x, y - H * .16, 4, H * .36);
    }
  } else if (kind === 'bloom') {
    for (let f = 0; f < 7; f++) {
      const x = rnd() * W, y = rnd() * H, r = W * (.1 + rnd() * .18);
      for (let p = 0; p < 7; p++) circle(x + Math.cos(p * .9) * r * .65, y + Math.sin(p * .9) * r * .65, r * .55, `hsla(${320 + f * 11},75%,${60 + f * 3}%,.55)`);
      circle(x, y, r * .35, '#fff3c4');
    }
  } else if (kind === 'grid') {
    circle(W / 2, H * .42, W * .3, '#ff4fa3');
    g.fillStyle = w.bg[1]; for (let i = 0; i < 7; i++) g.fillRect(0, H * .43 + i * H * .022, W, 2 + i);
    g.fillStyle = '#12002b'; g.fillRect(0, H * .58, W, H);
    g.strokeStyle = '#22e0ff'; g.lineWidth = 2;
    for (let i = -10; i <= 10; i++) { g.beginPath(); g.moveTo(W / 2 + i * W * .04, H * .58); g.lineTo(W / 2 + i * W * .3, H); g.stroke(); }
    for (let y = H * .58, d = 6; y < H; y += d, d *= 1.3) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  } else {
    for (let i = 0; i < 9; i++) circle(rnd() * W, rnd() * H, W * (.15 + rnd() * .3), `hsla(${200 + rnd() * 140},75%,${45 + rnd() * 30}%,.45)`);
  }
}
UI.WALLS = WALLS; UI.ACCENTS = ACCENTS; UI.paintWallpaper = paintWallpaper;
const WALL_PATH = '/data/wallpaper.jpg';
let wallHue = 255;
function imageHue(img) {
  const c = h('canvas', { width: 24, height: 24 }), g = c.getContext('2d');
  g.drawImage(img, 0, 0, 24, 24);
  const d = g.getImageData(0, 0, 24, 24).data;
  let x = 0, y = 0;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] / 255, gg = d[i + 1] / 255, b = d[i + 2] / 255, max = Math.max(r, gg, b), ch = max - Math.min(r, gg, b);
    if (!ch) continue;
    const hh = (max === r ? (gg - b) / ch : max === gg ? (b - r) / ch + 2 : (r - gg) / ch + 4) * Math.PI / 3;
    x += Math.cos(hh) * ch; y += Math.sin(hh) * ch;
  }
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
function applyWallpaper() {
  const c = $('wallpaper');
  c.width = 824; c.height = 1800;
  if (state.wallpaper === 'custom' && FS.exists(WALL_PATH)) {
    const img = new Image();
    img.onload = () => {
      if (state.wallpaper !== 'custom') return;
      c.width = img.width; c.height = img.height;
      c.getContext('2d').drawImage(img, 0, 0);
      wallHue = imageHue(img); applyTheme();
    };
    img.src = FS.read(WALL_PATH);
  } else {
    paintWallpaper(c, state.wallpaper);
    wallHue = (WALLS[state.wallpaper] || WALLS.blobs).hue;
    applyTheme();
  }
}
UI.setWallpaperImage = async dataUrl => {
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('That file is not a readable image')); img.src = dataUrl; });
  const k = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = h('canvas', { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  await FS.write(WALL_PATH, c.toDataURL('image/jpeg', .85), 'image/jpeg');
  OS.set('wallpaper', 'custom');
};
function applyTheme() {
  const H = Math.round(ACCENTS[state.accent] ?? wallHue), d = state.dark;
  const v = d ? {
    bg: `hsl(${H},14%,8%)`, surface: `hsl(${H},12%,14%)`, surface2: `hsl(${H},12%,21%)`, text: `hsl(${H},15%,92%)`, muted: `hsl(${H},10%,68%)`,
    primary: `hsl(${H},75%,76%)`, 'on-primary': `hsl(${H},60%,14%)`, container: `hsl(${H},42%,27%)`, 'on-container': `hsl(${H},80%,91%)`
  } : {
    bg: `hsl(${H},35%,96%)`, surface: '#fff', surface2: `hsl(${H},28%,90%)`, text: `hsl(${H},12%,11%)`, muted: `hsl(${H},9%,38%)`,
    primary: `hsl(${H},55%,36%)`, 'on-primary': '#fff', container: `hsl(${H},80%,87%)`, 'on-container': `hsl(${H},75%,13%)`
  };
  for (const [k, val] of Object.entries(v)) device.style.setProperty('--' + k, val);
  device.style.colorScheme = d ? 'dark' : 'light';
}
const colsNow = () => innerWidth >= 1100 ? state.cols + 4 : innerWidth >= 700 ? state.cols + 2 : state.cols;
function applyDisplay() {
  $('dim').style.opacity = OS.host.system ? 0 : (100 - state.brightness) / 100 * .85; /* on real hardware the backlight is controlled instead */
  device.style.fontSize = 14 * state.fontScale + 'px';
  device.style.setProperty('--cols', colsNow());
  device.style.setProperty('--icon-radius', { squircle: '32%', square: '16%' }[state.iconShape] || '50%');
}

/* ---------- status bar, battery, weather ---------- */
const battery = { level: 1, charging: false, real: false };
navigator.getBattery?.().then(b => {
  const sync = () => { Object.assign(battery, { level: b.level, charging: b.charging, real: true }); renderStatus(); renderWidgets(); };
  b.onlevelchange = b.onchargingchange = sync; sync();
}).catch(() => {});
UI.battery = battery;
const fmtTime = d => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const fmtDate = d => d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
function renderStatus() {
  const apps = [...new Set(state.notifications.map(n => n.appId))].slice(0, 3);
  $('statusbar').replaceChildren(
    h('div', { class: 'side' }, h('span', {}, fmtTime(new Date())), apps.map(id => icon(OS.apps.get(id)?.glyph || 'info'))),
    h('div', { class: 'side' }, state.dnd ? icon('dnd') : null, state.bluetooth ? icon('bt') : null, state.wifi ? icon('wifi') : null, state.airplane ? icon('plane') : null,
      icon('battery'), h('span', {}, Math.round(battery.level * 100) + '%' + (battery.charging && battery.real ? '⚡' : ''))));
}
function weather() {
  const live = OS.weatherNow;
  if (live && Date.now() - live.at < 3 * 3600e3) return { temp: state.unit === 'C' ? Math.round(live.c) : Math.round(live.c * 9 / 5 + 32), sky: live.sky, place: live.place };
  const day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
  const c = 8 + (day * 7919) % 19;
  return { temp: state.unit === 'C' ? c : Math.round(c * 9 / 5 + 32), sky: ['Sunny', 'Partly cloudy', 'Cloudy', 'Light rain', 'Breezy'][(day * 31) % 5] };
}
const NOTE_DIR = ROOT + '/Documents';
const newest = list => list.sort((a, b) => b.mtime - a.mtime)[0];
const WIDGETS = {
  clock: {
    name: 'Clock', open: () => OS.launch('clock'),
    paint: () => [h('div', { class: 'big' }, fmtTime(new Date())), h('div', {}, fmtDate(new Date()))]
  },
  weather: {
    name: 'Weather & battery', open: () => OS.set('unit', state.unit === 'C' ? 'F' : 'C'),
    paint: () => { const w = weather(); return [h('div', { class: 'big' }, w.temp + '°'), h('div', {}, w.sky), h('small', {}, (w.place ? w.place : state.wifi ? 'Simulated' : 'Offline') + ' · 🔋' + Math.round(battery.level * 100) + '%')]; }
  },
  note: {
    name: 'Note', open: w => OS.launch('notes', noteFor(w) ? { path: noteFor(w).path } : undefined),
    paint: w => { const n = noteFor(w); return n ? [h('b', {}, FS.base(n.path).replace(/\.txt$/, '')), h('div', { class: 'clip' }, n.data.slice(0, 400))] : [h('b', {}, 'Notes'), h('div', {}, 'No notes yet')]; },
    choose: w => UI.menu('Show which note?', [['Most recently edited', 'clock', () => setWidget(w, { path: null })], ...FS.walk(NOTE_DIR).filter(n => n.path.endsWith('.txt')).slice(0, 20).map(n => [FS.base(n.path), 'note', () => setWidget(w, { path: n.path })])])
  },
  photo: {
    name: 'Photo frame', open: w => OS.launch('gallery', photoFor(w) ? { path: photoFor(w).path } : undefined),
    paint: w => { const n = photoFor(w); return n ? [h('img', { src: n.data, alt: FS.base(n.path), draggable: false })] : [h('div', {}, 'No pictures yet')]; },
    choose: w => UI.menu('Show which picture?', [['Newest picture', 'clock', () => setWidget(w, { path: null })], ...pictures().slice(0, 20).map(n => [FS.base(n.path), 'image', () => setWidget(w, { path: n.path })])])
  },
  calendar: {
    name: 'Calendar', open: () => OS.launch('calendar'),
    paint: w => {
      const d = new Date(), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const next = OS.appData('calendar').get('events', []).filter(e => e.date >= today).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).slice(0, w.size === 'large' ? 6 : 2);
      return [h('b', {}, 'Upcoming'), ...(next.length ? next.map(e => h('div', { class: 'event' }, `${e.date === today ? 'Today' : e.date.slice(5)} ${e.time} · ${e.title}`)) : [h('div', {}, 'No upcoming events')])];
    }
  }
};
const pictures = () => [ROOT + '/DCIM', ROOT + '/Pictures'].flatMap(d => FS.walk(d)).filter(n => n.mime.startsWith('image/')).sort((a, b) => b.mtime - a.mtime);
const noteFor = w => (w.path && FS.stat(w.path)) || newest(FS.walk(NOTE_DIR).filter(n => n.path.endsWith('.txt')));
const photoFor = w => (w.path && FS.stat(w.path)) || pictures()[0];
function paintWidget(el) {
  const w = state.widgets.find(x => x.id === el.dataset.widget);
  if (w) el.replaceChildren(...WIDGETS[w.type].paint(w));
}
function renderWidgets() { $('home').querySelectorAll('.widget').forEach(paintWidget); }
function setWidget(w, changes) { Object.assign(w, changes); OS.save(); renderHome(); }
let widgetTimer = 0;
OS.on('fs', () => { clearTimeout(widgetTimer); widgetTimer = setTimeout(renderWidgets, 300); });
/* height in pixels of a page's widgets, matching the two-column CSS grid */
function widgetHeight(ws) {
  let total = 0, half = false;
  for (const w of ws) {
    if (w.size === 'small') { if (!half) total += 118; half = !half; }
    else { total += w.size === 'large' ? 238 : 118; half = false; }
  }
  return total;
}
function fitsPage(ws) {
  const pager = $('home').querySelector('.pager');
  return !pager || !pager.clientHeight || widgetHeight(ws) <= pager.clientHeight;
}
const widgetsOn = n => state.widgets.filter(w => w.page === n);
function addWidget(type) {
  commit();
  const w = { id: 'w' + Date.now().toString(36), type, size: type === 'clock' || type === 'weather' ? 'small' : 'wide', page };
  if (!fitsPage([...widgetsOn(page), w])) return UI.toast('No room on this page. Try another page.');
  state.widgets.push(w); OS.save(); renderHome();
}
function widgetMenu(id) {
  commit();
  const w = state.widgets.find(x => x.id === id);
  if (!w) return;
  const resize = size => () => { if (!fitsPage(widgetsOn(w.page).map(x => x === w ? { size } : x))) return UI.toast('That size does not fit here'); setWidget(w, { size }); };
  const move = to => () => {
    if (!fitsPage([...widgetsOn(to), w])) return UI.toast('No room on that page');
    while (state.pages.length <= to) state.pages.push([]);
    page = to; setWidget(w, { page: to });
  };
  const index = state.widgets.indexOf(w);
  UI.menu(WIDGETS[w.type].name + ' widget', [
    WIDGETS[w.type].choose && ['Choose content', 'edit', () => WIDGETS[w.type].choose(w)],
    w.size !== 'small' && ['Size: small', 'square', resize('small')],
    w.size !== 'wide' && ['Size: wide', 'display', resize('wide')],
    w.size !== 'large' && ['Size: large', 'apps', resize('large')],
    index > 0 && ['Move earlier', 'up', () => { state.widgets.splice(index, 1); state.widgets.splice(index - 1, 0, w); OS.save(); renderHome(); }],
    ['Move to next page', 'apps', move(w.page + 1)],
    w.page > 0 && ['Move to previous page', 'back', move(w.page - 1)],
    ['Remove widget', 'x', () => { state.widgets = state.widgets.filter(x => x !== w); OS.save(); renderHome(); }]
  ]);
}
function widgetElement(w) {
  const el = h('button', { class: `widget ${w.type} ${w.size}`, 'data-widget': w.id, 'aria-label': WIDGETS[w.type].name + ' widget',
    onclick: () => WIDGETS[w.type].open(state.widgets.find(x => x.id === w.id)),
    oncontextmenu: e => { e.preventDefault(); if (pointerType !== 'touch' && !stack.length) widgetMenu(w.id); } });
  let timer = 0, held = false;
  drag(el, {
    start: e => { held = false; pointerType = e.pointerType; e.stopPropagation(); timer = setTimeout(() => { held = true; if (!stack.length) widgetMenu(w.id); }, 500); },
    move: (dx, dy) => { clearTimeout(timer); if (!held) follow(dx, dy); },
    end: (dx, dy, e, ms) => { clearTimeout(timer); if (held) eatClick(); else swipeHome(dx, dy, ms); }
  });
  paintWidget(el);
  return el;
}

/* ---------- home screen pages and drawer ---------- */
let page = 0, view = [[]], pointerType = 'mouse';
const folders = () => state.folders || (state.folders = {});
const onAnyPage = id => state.pages.some(p => p.includes(id) || p.some(x => folders()[x]?.apps.includes(id)));
const known = id => OS.apps.has(id) || !!folders()[id];
const dot = ids => state.notifications.some(n => ids.includes(n.appId)) ? h('i', { class: 'dot' }) : null;
function removeFromHome(id) {
  state.pages = state.pages.map(p => p.filter(x => x !== id));
  state.dock = state.dock.filter(x => x !== id);
  Object.values(folders()).forEach(f => { f.apps = f.apps.filter(x => x !== id); });
  OS.save(); renderHome();
}
/* Folders with fewer than two apps turn back into plain icons. */
function tidyFolders() {
  for (const [fid, f] of Object.entries(folders())) {
    f.apps = f.apps.filter(id => OS.apps.has(id));
    if (f.apps.length >= 2) continue;
    state.pages = state.pages.map(p => p.flatMap(x => x === fid ? f.apps : [x]));
    delete folders()[fid];
  }
}
function openFolder(fid) {
  const f = folders()[fid];
  if (!f) return;
  modal(close => {
    const name = h('input', { class: 'field', value: f.name, 'aria-label': 'Folder name', onchange: e => { f.name = e.target.value.trim() || 'Folder'; OS.save(); renderHome(); } });
    const grid = h('div', { class: 'grid folder-grid' }, f.apps.filter(id => OS.apps.has(id)).map(id => {
      const menu = () => UI.menu(OS.apps.get(id).name, [
        ['Open', 'check', () => { close(); OS.launch(id); }],
        ['Move out of folder', 'back', () => { close(); f.apps = f.apps.filter(x => x !== id); const i = state.pages.findIndex(p => p.includes(fid)); state.pages[Math.max(0, i)].push(id); OS.save(); renderHome(); }],
        ['Remove from Home', 'x', () => { close(); removeFromHome(id); }]
      ]);
      let timer = 0, long = false;
      return h('button', { class: 'app-icon', 'data-id': id,
        onpointerdown: () => { long = false; timer = setTimeout(() => { long = true; menu(); }, 500); },
        onpointerup: () => clearTimeout(timer), onpointerleave: () => clearTimeout(timer),
        oncontextmenu: e => { e.preventDefault(); clearTimeout(timer); if (!long) menu(); long = true; },
        onclick: () => { if (long) return; close(); OS.launch(id); } }, appArt(id), h('span', {}, OS.apps.get(id).name));
    }));
    return [name, grid];
  });
}
function merge(id, target) {
  if (folders()[id] || state.dock.includes(target)) return false;
  const page = view.findIndex(p => p.includes(target));
  if (page < 0) return false;
  view = view.map(p => p.filter(x => x !== id));
  state.dock = state.dock.filter(x => x !== id);
  if (folders()[target]) folders()[target].apps.push(id);
  else {
    const fid = 'folder:' + Date.now().toString(36);
    folders()[fid] = { name: 'Folder', apps: [target, id] };
    view[page][view[page].indexOf(target)] = fid;
  }
  return true;
}
const eatClick = () => {
  const eat = c => { c.stopPropagation(); c.preventDefault(); };
  addEventListener('click', eat, true); setTimeout(() => removeEventListener('click', eat, true), 60);
};
/* "view" is what fits on this screen. It is only saved when the user rearranges,
   so rotating or resizing never rewrites the stored layout. */
let visualOf = []; /* stored page number -> page number on screen */
const commit = () => {
  state.widgets.forEach(w => { w.page = visualOf[w.page] ?? w.page; });
  visualOf = view.map((p, i) => i);
  state.pages = view.map(p => p.slice()); OS.save(); renderHome();
};
function showPage(n) {
  page = Math.max(0, Math.min(view.length - 1, n));
  const track = $('home').querySelector('.track');
  if (track) track.style.transform = `translateX(${-100 * page}%)`;
  $('home').querySelectorAll('.dots button').forEach((d, i) => d.classList.toggle('on', i === page));
}
function addPage() { view.push([]); page = view.length - 1; commit(); }
function removePage(i) {
  if (view.length < 2) return UI.toast('You need at least one page');
  if (view[i].length || state.widgets.some(w => (visualOf[w.page] ?? w.page) === i)) return UI.toast('Move the apps and widgets off this page first');
  view.splice(i, 1);
  visualOf = visualOf.map(v => v > i ? v - 1 : v); page = Math.min(page, view.length - 1); commit();
}
function addToHome(id) {
  if (onAnyPage(id) || state.dock.includes(id)) return;
  renderHome();
  const cap = capacity();
  let i = view.findIndex((p, n) => p.length < cap(n));
  if (i < 0) i = view.push([]) - 1;
  view[i].push(id); commit();
}
function moveToPage(id, to) {
  view = view.map(p => p.filter(x => x !== id));
  if (!view[to]) view[to] = [];
  view[to].push(id); page = to; commit();
}
function pageMenu() {
  UI.menu(`Page ${page + 1} of ${view.length}`, [
    ['Add widget', 'apps', () => UI.menu('Add widget', Object.entries(WIDGETS).map(([type, w]) => [w.name, 'plus', () => addWidget(type)]))],
    ['Add page', 'plus', addPage],
    ['Remove this page', 'trash', () => removePage(page)],
    ['Wallpaper & style', 'palette', () => OS.launch('settings', { page: 'style' })]
  ]);
}
/* the page / drawer / shade follow the finger while it moves, then settle with a spring-like ease */
let followMode = '';
function follow(dx, dy) {
  if (UI.isBlocked && UI.isBlocked()) return;
  const track = $('home').querySelector('.track'), d = $('drawer');
  if (!followMode) { if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) followMode = 'x'; else if (dy < -10 && Math.abs(dy) > Math.abs(dx)) followMode = 'up'; else if (dy > 10 && Math.abs(dy) > Math.abs(dx)) followMode = 'down'; else return; }
  if (followMode === 'x' && track) {
    const atEdge = (page === 0 && dx > 0) || (page === view.length - 1 && dx < 0);
    track.style.transition = 'none';
    track.style.transform = `translateX(calc(${-100 * page}% + ${atEdge ? dx * .3 : dx}px))`;
  } else if (followMode === 'up' && !OS.current) {
    d.classList.add('drag'); d.style.transform = `translateY(${Math.max(0, device.clientHeight + dy)}px)`;
  } else if (followMode === 'down' && !OS.current) {
    if (!shade.classList.contains('drag')) { renderShade(); shade.classList.add('drag'); }
    shade.style.transform = `translateY(${Math.min(0, dy * 1.6 - device.clientHeight)}px)`;
  }
}
function settleFollow() {
  const track = $('home').querySelector('.track');
  if (followMode === 'x' && track) { track.style.transition = ''; showPage(page); }
  followMode = '';
}
function swipeHome(dx, dy, ms) {
  const mode = followMode, flick = ms < 260;
  const horiz = Math.abs(dx) > Math.abs(dy);
  settleFollow();
  if (horiz && (Math.abs(dx) > 50 || (flick && Math.abs(dx) > 22))) showPage(page + (dx < 0 ? 1 : -1));
  else if (!horiz && (dy < -60 || (flick && dy < -28))) openDrawer();
  else if (!horiz && (dy > 80 || (flick && dy > 36))) openShade();
  else { panel($('drawer'), isOpen($('drawer'))); if (!isOpen(shade)) panel(shade, false); }
}
function appMenu(id) {
  const app = OS.apps.get(id), onHome = onAnyPage(id) || state.dock.includes(id);
  const at = view.findIndex(p => p.includes(id));
  UI.menu(app.name, [
    ['Open', 'check', () => OS.launch(id)],
    ['App info', 'info', () => OS.launch('settings', { page: 'app', id })],
    at >= 0 && ['Move to next page', 'apps', () => moveToPage(id, at + 1)],
    at > 0 && ['Move to previous page', 'back', () => moveToPage(id, at - 1)],
    onHome ? ['Remove from Home', 'x', () => removeFromHome(id)]
      : ['Add to Home', 'plus', () => { addToHome(id); UI.toast('Added to Home'); }],
    !app.system && ['Uninstall', 'trash', async () => { if (await UI.confirm(`Uninstall ${app.name}?`, 'Its saved data will be removed. Files it exported stay.', 'Uninstall')) { OS.store.uninstall(app.key || app.name); UI.toast(app.name + ' uninstalled'); } }]
  ]);
}
function drop(id, x, y) {
  const under = document.elementFromPoint(x, y);
  const grid = under?.closest('#home .grid');
  if (!grid) return false;
  const over = under.closest('.app-icon');
  const target = over?.dataset.id;
  if (target === id) return false;
  /* dropping on the middle of an icon makes a folder; near its side reorders */
  if (target) {
    const art = over.querySelector('.art').getBoundingClientRect();
    if (Math.hypot(x - (art.left + art.width / 2), y - (art.top + art.height / 2)) < art.width * .3 && merge(id, target)) return true;
  }
  const toDock = grid.classList.contains('dock');
  const to = toDock ? state.dock : view[+grid.dataset.page];
  if (toDock && !state.dock.includes(id) && state.dock.length >= 5) { UI.toast('The dock is full'); return false; }
  const index = target ? to.indexOf(target) : to.length;
  view.forEach(p => { const i = p.indexOf(id); if (i >= 0) p.splice(i, 1); });
  const d = state.dock.indexOf(id);
  if (d >= 0) state.dock.splice(d, 1);
  to.splice(index, 0, id);
  return true;
}
function appButton(id, onHome) {
  const folder = folders()[id];
  const open = () => folder ? openFolder(id) : OS.launch(id);
  const menu = () => folder ? openFolder(id) : appMenu(id);
  const art = () => folder ? h('div', { class: 'art folder' }, folder.apps.slice(0, 4).map(a => appArt(a))) : appArt(id);
  const b = h('button', { class: 'app-icon', 'data-id': id, onclick: open, oncontextmenu: e => { e.preventDefault(); if (pointerType !== 'touch' && !stack.length) menu(); } },
    art(), h('span', {}, folder ? folder.name : OS.apps.get(id).name), dot(folder ? folder.apps : [id]));
  let timer = 0, held = false, ghost = null, edge = 0, flipper = 0, startX = 0, startY = 0, pages = 0;
  const place = (x, y) => {
    const r = device.getBoundingClientRect();
    ghost.style.left = x - r.left - 40 + 'px'; ghost.style.top = y - r.top - 50 + 'px';
  };
  const stopFlip = () => { clearInterval(flipper); flipper = 0; edge = 0; };
  function flip() {
    if (edge > 0 && page === view.length - 1) {
      if (!view[page].length) return;
      view.push([]);
      const track = $('home').querySelector('.track');
      track.append(h('div', { class: 'page' }, h('div', { class: 'grid main', 'data-page': view.length - 1 })));
      $('home').querySelector('.dots').append(h('button', { 'aria-label': 'Page ' + view.length }));
    }
    showPage(page + edge);
  }
  drag(b, {
    start: e => {
      held = false; pointerType = e.pointerType; startX = e.clientX; startY = e.clientY;
      timer = setTimeout(() => {
        held = true;
        if (!onHome) return menu();
        pages = view.length;
        b.classList.add('dragging');
        ghost = h('div', { class: 'app-icon ghost' }, art());
        device.append(ghost); place(startX, startY);
      }, 450);
      e.stopPropagation();
    },
    move: (dx, dy, e) => {
      if (!held) return clearTimeout(timer);
      if (!ghost) return;
      place(e.clientX, e.clientY);
      const r = device.getBoundingClientRect();
      const side = e.clientX > r.right - 36 ? 1 : e.clientX < r.left + 36 ? -1 : 0;
      if (side === edge) return;
      stopFlip(); edge = side;
      if (side) flipper = setInterval(flip, 550);
    },
    end: (dx, dy, e) => {
      clearTimeout(timer); stopFlip();
      ghost?.remove(); ghost = null;
      b.classList.remove('dragging');
      if (!held) { if (onHome) swipeHome(dx, dy); return; }
      eatClick();
      if (!onHome) return;
      const moved = Math.hypot(dx, dy) >= 12 && drop(id, e.clientX, e.clientY);
      /* forget pages that were created during this drag but left empty */
      while (view.length > pages && !view[view.length - 1].length) view.pop();
      if (moved) commit();
      else { renderHome(); if (Math.hypot(dx, dy) < 12 && !stack.length) menu(); }
    }
  });
  return b;
}
let capacity = () => () => 99;
function renderHome() {
  tidyFolders();
  state.pages = state.pages.map(p => p.filter(known));
  if (!state.pages.length) state.pages = [[]];
  state.dock = state.dock.filter(id => OS.apps.has(id));
  const track = h('div', { class: 'track' }), pager = h('div', { class: 'pager' }, track), dots = h('div', { class: 'dots' });
  const dock = h('div', { class: 'grid dock', style: `grid-template-columns:repeat(${Math.max(4, state.dock.length)},1fr)` }, state.dock.map(id => appButton(id, true)));
  $('home').replaceChildren(pager, dots, h('button', { class: 'homesearch', 'aria-label': 'Search everything', onclick: () => { openDrawer(); searchBox.focus(); } }, icon('search'), 'Search'), dock);
  while (state.widgets.some(w => w.page >= state.pages.length)) state.pages.push([]);
  /* measure, then split pages that do not fit */
  const height = pager.clientHeight, cell = 66 + 15 * state.fontScale, tops = [];
  capacity = () => n => height ? colsNow() * Math.max(0, Math.floor((height - (tops[n] || 0) + 12) / (cell + 12))) : 99;
  const cap = capacity();
  view = []; visualOf = [];
  state.pages.forEach((stored, s) => {
    let rest = stored.slice();
    visualOf[s] = view.length;
    tops[view.length] = widgetHeight(widgetsOn(s));
    do { const n = height ? cap(view.length) : 99; view.push(rest.slice(0, n)); rest = rest.slice(n); } while (rest.length);
  });
  view.forEach((ids, n) => {
    const grid = h('div', { class: 'grid main', 'data-page': n }, ids.map(id => appButton(id, true)));
    const ws = state.widgets.filter(w => visualOf[w.page] === n);
    track.append(h('div', { class: 'page' }, ws.length ? h('div', { class: 'widgets' }, ws.map(widgetElement)) : null, grid));
    dots.append(h('button', { 'aria-label': 'Page ' + (n + 1), onclick: () => showPage(n) }));
  });
  track.style.transition = 'none';
  showPage(page);
  track.offsetWidth; /* apply the position before animations are re-enabled */
  track.style.transition = '';
}
const searchBox = h('input', { class: 'search', type: 'search', placeholder: 'Search apps, files, settings', 'aria-label': 'Search apps', autocomplete: 'off' });
const drawerGrid = h('div', { class: 'grid' });
const drawerScroll = h('div', { class: 'scroll' }, drawerGrid);
const drawerHandle = h('div', { class: 'handle', title: 'Close', onclick: () => closeDrawer() });
$('drawer').append(drawerHandle, searchBox, drawerScroll);
const matches = () => [...OS.apps.values()].filter(a => a.name.toLowerCase().includes(searchBox.value.trim().toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
const SETTINGS = [
  ['network', 'Network & internet', 'wifi bluetooth airplane'], ['style', 'Wallpaper & style', 'theme dark color accent icons columns'],
  ['security', 'Security', 'lock pin password pattern'], ['display', 'Display', 'brightness font timeout'], ['sound', 'Sound & notifications', 'volume do not disturb'],
  ['storage', 'Storage', 'backup restore reset cache'], ['apps', 'Apps', 'uninstall permissions'], ['system', 'System', 'about version navigation gestures']
];
/* settings, files, note text, contacts and events that contain the words typed */
function findEverything(q) {
  if (q.length < 2) return [];
  const has = text => String(text).toLowerCase().includes(q);
  const files = [...FS.walk(ROOT)];
  return [
    ...SETTINGS.filter(s => has(s[1] + ' ' + s[2])).map(s => ['Settings', s[1], '', 'gear', () => OS.launch('settings', { page: s[0] })]),
    ...files.filter(n => has(FS.base(n.path)) || (/\.(txt|md|json|csv)$/i.test(n.path) && has(n.data))).slice(0, 8).map(n => {
      const note = n.path.startsWith(NOTE_DIR + '/') && n.path.endsWith('.txt');
      const image = n.mime.startsWith('image/');
      return [note ? 'Note' : 'File', FS.base(n.path), FS.parent(n.path).replace(ROOT, 'Internal storage'), note ? 'note' : image ? 'image' : 'file',
        () => OS.launch(note ? 'notes' : image ? 'gallery' : 'files', { path: n.path })];
    }),
    ...OS.appData('contacts').get('people', []).filter(p => has(`${p.name} ${p.phone} ${p.email}`)).slice(0, 5).map(p => ['Contact', p.name, p.phone || p.email, 'apps', () => OS.launch('contacts', { query: p.name })]),
    ...OS.appData('calendar').get('events', []).filter(e => has(e.title)).slice(0, 5).map(e => ['Event', e.title, e.date, 'clock', () => OS.launch('calendar', { date: e.date })])
  ];
}
const drawerResults = h('div', { class: 'list', style: 'margin-top:14px' });
drawerScroll.append(drawerResults);
function renderDrawer() {
  const list = matches(), found = findEverything(searchBox.value.trim().toLowerCase());
  drawerGrid.replaceChildren(...list.map(a => appButton(a.id, false)));
  drawerResults.replaceChildren(...found.map(([kind, title, sub, glyph, run]) => h('button', { class: 'item', onclick: () => { searchBox.blur(); run(); } }, icon(glyph), h('span', { class: 'grow' }, title, h('small', {}, [kind, sub].filter(Boolean).join(' · '))))));
  if (!list.length && !found.length) drawerGrid.replaceChildren(h('div', { class: 'empty', style: 'grid-column:1/-1' }, 'Nothing found'));
}
searchBox.addEventListener('input', renderDrawer);
searchBox.addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  const a = matches()[0];
  if (a) { searchBox.blur(); OS.launch(a.id); } else drawerResults.querySelector('button')?.click();
});
const panel = (el, open) => { el.classList.remove('drag'); el.style.transform = ''; el.classList.toggle('open', open); if (el.id === 'drawer') device.classList.toggle('drawer-open', open); };
function openDrawer() { searchBox.value = ''; renderDrawer(); drawerScroll.scrollTop = 0; panel($('drawer'), true); }
function closeDrawer() { searchBox.blur(); panel($('drawer'), false); }
const isOpen = el => el.classList.contains('open');

let holdTimer = 0;
drag($('home'), {
  start: e => {
    pointerType = e.pointerType;
    if (e.target.closest('button')) return;
    holdTimer = setTimeout(() => { eatClickOnRelease = true; if (!stack.length) pageMenu(); }, 550);
    addEventListener('pointerup', () => { clearTimeout(holdTimer); if (eatClickOnRelease) { eatClickOnRelease = false; eatClick(); } }, { once: true });
  },
  move: (dx, dy) => { clearTimeout(holdTimer); follow(dx, dy); },
  end: (dx, dy, e, ms) => { clearTimeout(holdTimer); swipeHome(dx, dy, ms); }
});
let eatClickOnRelease = false, wheelAt = 0;
$('home').addEventListener('wheel', e => {
  const side = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
  if (side) { if (Math.abs(side) > 20 && Date.now() - wheelAt > 450) { wheelAt = Date.now(); showPage(page + Math.sign(side)); } }
  else if (e.deltaY > 30) openDrawer();
}, { passive: true });
$('home').addEventListener('contextmenu', e => { if (!e.target.closest('button')) { e.preventDefault(); if (pointerType !== 'touch' && !stack.length) pageMenu(); } });
addEventListener('keydown', e => {
  if (OS.current || UI.isBlocked() || isOpen($('drawer'))) return;
  if (e.key === 'ArrowRight') showPage(page + 1);
  if (e.key === 'ArrowLeft') showPage(page - 1);
});
let resizeTimer = 0;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (OS.ready && !device.querySelector('.ghost') && document.activeElement?.tagName !== 'INPUT') renderHome(); }, 200); });
OS.on('addhome', addToHome);
drag(drawerHandle, { end: (dx, dy) => { if (dy > 40) closeDrawer(); } });
let touchY = null;
drawerScroll.addEventListener('touchstart', e => { touchY = drawerScroll.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
drawerScroll.addEventListener('touchend', e => { if (touchY !== null && e.changedTouches[0].clientY - touchY > 90) closeDrawer(); }, { passive: true });

/* ---------- notification shade ---------- */
const shade = $('shade');
function notifCard(n, onOpen) {
  const card = h('div', { class: 'notif' }, icon(OS.apps.get(n.appId)?.glyph || 'info'),
    h('div', { class: 'grow', onclick: onOpen }, h('small', {}, `${OS.apps.get(n.appId)?.name || 'System'} · ${fmtTime(new Date(n.time))}`), h('div', {}, h('b', {}, n.title)), h('div', {}, n.text)),
    iconBtn('x', 'Dismiss', () => OS.dismiss(n.id)));
  drag(card, {
    start: e => { e.stopPropagation(); },
    move: dx => { card.style.transform = `translateX(${dx}px)`; },
    end: dx => { if (Math.abs(dx) > 110) { card.style.transform = `translateX(${dx > 0 ? 480 : -480}px)`; card.style.opacity = 0; setTimeout(() => OS.dismiss(n.id), 200); } else card.style.transform = ''; }
  });
  return card;
}
function setAirplane(on) {
  if (on) { state.radioBefore = { wifi: state.wifi, bluetooth: state.bluetooth }; state.wifi = state.bluetooth = false; }
  else Object.assign(state, state.radioBefore || {});
  OS.set('airplane', on);
}
UI.setAirplane = setAirplane;
const sliderRow = (glyph, key, min, label) => h('label', { class: 'slider' }, icon(glyph),
  h('input', { type: 'range', min, max: 100, value: state[key], 'aria-label': label, 'data-key': key, oninput: e => OS.set(key, +e.target.value) }));
UI.sliderRow = sliderRow;
const grabber = h('div', { class: 'grabber', onclick: () => closeShade() }, '▔▔▔');
drag(grabber, { end: (dx, dy) => { if (dy < -30) closeShade(); } });
function renderShade() {
  const tile = (glyph, label, on, sub, fn) => h('button', { class: 'tile' + (on ? ' on' : ''), 'aria-pressed': String(!!on), onclick: fn }, icon(glyph), h('span', {}, label, h('small', {}, sub)));
  const onoff = v => v ? 'On' : 'Off';
  shade.replaceChildren(
    h('div', { class: 'row' }, h('div', { style: 'flex:1' }, h('div', { style: 'font-size:2em' }, fmtTime(new Date())), fmtDate(new Date())),
      iconBtn('gear', 'Settings', () => OS.launch('settings')), iconBtn('lock', 'Lock', () => lock()), iconBtn('power', 'Power menu', () => powerMenu())),
    h('div', { class: 'tiles' },
      tile('wifi', 'Wi-Fi', state.wifi, OS.netLabel ? OS.netLabel() : (state.wifi ? 'WebNet' : 'Off'), () => OS.set('wifi', !state.wifi)),
      tile('bt', 'Bluetooth', state.bluetooth, onoff(state.bluetooth), () => OS.set('bluetooth', !state.bluetooth)),
      tile('moon', 'Dark theme', state.dark, onoff(state.dark), () => OS.set('dark', !state.dark)),
      tile('dnd', 'Do Not Disturb', state.dnd, onoff(state.dnd), () => OS.set('dnd', !state.dnd)),
      tile('plane', 'Airplane mode', state.airplane, onoff(state.airplane), () => setAirplane(!state.airplane))),
    sliderRow('sun', 'brightness', 10, 'Brightness'), sliderRow('vol', 'volume', 0, 'Volume'),
    ...state.notifications.map(n => notifCard(n, () => { OS.dismiss(n.id); OS.launch(n.appId); })),
    state.notifications.length ? h('button', { class: 'btn tonal', style: 'align-self:flex-end;flex:none', onclick: () => OS.dismiss() }, 'Clear all') : h('div', { style: 'text-align:center;opacity:.6;padding:14px' }, 'No notifications'),
    grabber);
}
function openShade() { if (isLocked()) return; $('headsup').replaceChildren(); renderShade(); panel(shade, true); device.classList.add('shade-open'); }
function closeShade() { panel(shade, false); device.classList.remove('shade-open'); }
drag($('statusbar'), {
  start: () => !isLocked(),
  move: (dx, dy) => { if (!isOpen(shade) && dy > 0) { if (!shade.classList.contains('drag')) { renderShade(); shade.classList.add('drag'); } shade.style.transform = `translateY(${Math.min(0, dy * 2 - device.clientHeight)}px)`; } },
  end: (dx, dy, e, ms, moved) => {
    if (!moved) return isOpen(shade) ? closeShade() : openShade();
    if (dy > 60) openShade(); else closeShade();
  }
});

/* ---------- lock screen and screen timeout ---------- */
const lockEl = $('lock');
let attempts = 0, blockedUntil = 0, entry = '', authShown = false;
const isLocked = () => lockEl.classList.contains('open') && !lockEl.classList.contains('leaving');
UI.isLocked = isLocked;
UI.hash = (text, salt) => {
  let a = 0x811c9dc5, b = 0x1000193;
  const s = salt + '|' + text;
  for (let r = 0; r < 500; r++) for (let i = 0; i < s.length; i++) { a = Math.imul(a ^ s.charCodeAt(i), 16777619); b = Math.imul(b + a + r, 2246822519); }
  return (a >>> 0).toString(16) + (b >>> 0).toString(16);
};
UI.checkSecret = text => !!state.lock && UI.hash(text, state.lock.salt) === state.lock.hash;
function unlock() {
  if (lockEl.classList.contains('leaving')) return;
  lockEl.classList.add('leaving'); device.classList.remove('locked'); device.classList.add('unlocking'); entry = ''; authShown = false; attempts = 0;
  setTimeout(() => { lockEl.classList.remove('open', 'leaving'); lockEl.style.transform = lockEl.style.opacity = ''; device.classList.remove('unlocking'); }, 380);
  if (OS.current) OS.tasks.find(t => t.id === OS.current)?.instance?.resume?.();
}
function tryUnlock(secret) {
  const wait = Math.ceil((blockedUntil - Date.now()) / 1000);
  if (wait > 0) return renderLock(`Too many attempts. Wait ${wait}s`);
  if (UI.checkSecret(secret)) return unlock();
  entry = '';
  if (++attempts >= 5) { attempts = 0; blockedUntil = Date.now() + 30000; return renderLock('Too many attempts. Wait 30s'); }
  renderLock(state.lock.type === 'pin' ? 'Wrong PIN' : 'Wrong password');
}
function swipeUnlock() { if (!state.lock) return unlock(); lockEl.style.transform = lockEl.style.opacity = ''; authShown = true; entry = ''; renderLock(); }
function press(k) {
  if (k === 'del') entry = entry.slice(0, -1);
  else if (k === 'ok') return tryUnlock(entry);
  else if (entry.length < 16) entry += k;
  lockEl.querySelector('.dots').textContent = '•'.repeat(entry.length);
}
function renderLock(message) {
  const now = new Date();
  if (!authShown) {
    lockEl.replaceChildren(
      icon('lock'), h('div', { class: 'time' }, fmtTime(now).replace(/\s?[AP]M/i, '')), h('div', {}, fmtDate(now)),
      ...state.notifications.slice(0, 3).map(n => h('div', { class: 'notif' }, icon(OS.apps.get(n.appId)?.glyph || 'info'), h('div', { class: 'grow' }, h('b', {}, n.title), h('div', {}, state.lock ? 'Unlock to view' : n.text)))),
      h('button', { class: 'hint', onclick: swipeUnlock }, icon('up'), 'Swipe up to unlock'), h('div', { class: 'brand' }, `SAMSOFT Arnold OS ${OS.build.version}`));
    return;
  }
  const back = h('button', { class: 'hint', onclick: () => { authShown = false; renderLock(); } }, 'Cancel');
  const msg = h('div', { role: 'status' }, message || (state.lock.type === 'pin' ? 'Enter PIN' : 'Enter password'));
  if (state.lock.type === 'pin') {
    lockEl.replaceChildren(msg, h('div', { class: 'dots' }, '•'.repeat(entry.length)),
      h('div', { class: 'pad' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'].map(k =>
        h('button', { class: k === 'ok' ? 'ok' : '', 'aria-label': k, onclick: () => press(k) }, k === 'del' ? '⌫' : k === 'ok' ? icon('check') : k))), back);
  } else {
    const input = h('input', { class: 'field', type: 'password', 'aria-label': 'Password', autocomplete: 'off' });
    lockEl.replaceChildren(msg, h('form', { style: 'display:contents', onsubmit: e => { e.preventDefault(); tryUnlock(input.value); } }, input, h('button', { class: 'btn' }, 'Unlock')), back);
    input.focus();
  }
}
function lock() {
  while (stack.length) stack[stack.length - 1](null);
  closePanels();
  OS.pauseCurrent();
  authShown = false; entry = '';
  lockEl.classList.remove('leaving'); lockEl.style.transform = lockEl.style.opacity = '';
  lockEl.classList.add('open'); device.classList.add('locked');
  renderLock();
}
UI.lock = lock;
function powerMenu() {
  UI.menu('Power', [
    ['Screen off', 'moon', () => screenOff()],
    ['Lock', 'lock', () => lock()],
    ['Restart', 'flip', async () => { OS.flush(); if (OS.beforePower) await OS.beforePower(); if (OS.host.system) await UI.guard(() => OS.host.call('/api/power', { action: 'reboot' })); else location.reload(); }],
    ['Shut down', 'power', async () => {
      if (OS.host.system) { if (await UI.confirm('Shut down this computer?', '', 'Shut down')) { OS.flush(); if (OS.beforePower) await OS.beforePower(); await UI.guard(() => OS.host.call('/api/power', { action: 'poweroff' })); } return; }
      [...OS.tasks].forEach(t => OS.kill(t.id));
      lock(); OS.flush();
      device.append(h('div', { class: 'off' }, h('button', { class: 'ib', 'aria-label': 'Power on', onclick: () => location.reload() }, icon('power'))));
    }]
  ]);
}
function screenOff() { lock(); $('screenoff').style.display = 'block'; }
$('screenoff').addEventListener('click', () => { $('screenoff').style.display = 'none'; lastInput = Date.now(); });
drag(lockEl, {
  move: (dx, dy) => { if (authShown || lockEl.classList.contains('leaving')) return; const d = Math.min(0, dy); lockEl.style.transition = 'none'; lockEl.style.transform = `translateY(${d}px)`; lockEl.style.opacity = Math.max(.15, 1 + d / 520); },
  end: (dx, dy, e, ms) => {
    lockEl.style.transition = '';
    if (!authShown && (dy < -70 || (dy < -30 && ms < 260))) swipeUnlock();
    else { lockEl.style.transform = lockEl.style.opacity = ''; }
  }
});
UI.isBlocked = () => isLocked() || stack.length > 0 || isOpen(shade) || $('recents').classList.contains('open');
let lastInput = Date.now();
for (const t of ['pointerdown', 'pointermove', 'keydown', 'wheel']) addEventListener(t, () => { lastInput = Date.now(); }, { capture: true, passive: true });
setInterval(() => {
  if (!state.timeout || $('screenoff').style.display === 'block' || Date.now() - lastInput < state.timeout * 1000) return;
  if (OS.tasks.find(t => t.id === OS.current)?.awake) return;
  screenOff();
}, 1000);

/* ---------- recents, back, home ---------- */
const recents = $('recents');
function renderRecents() {
  const area = $('windows');
  const W = area.clientWidth, H = area.clientHeight;
  if (!OS.tasks.length) { recents.replaceChildren(h('p', {}, 'No recent apps')); return; }
  const cards = h('div', { class: 'cards' });
  recents.replaceChildren(cards, h('button', { class: 'btn tonal', onclick: () => { [...OS.tasks].forEach(t => OS.kill(t.id)); closePanels(); OS.home(); } }, 'Clear all'));
  cards.addEventListener('wheel', e => { cards.scrollLeft += e.deltaY; }, { passive: true });
  for (const task of [...OS.tasks]) {
    const app = OS.apps.get(task.id), copy = task.el.cloneNode(true);
    copy.hidden = false; copy.removeAttribute('data-app');
    const from = task.el.querySelectorAll('canvas');
    copy.querySelectorAll('canvas').forEach((c, i) => { if (from[i].width) c.getContext('2d').drawImage(from[i], 0, 0); });
    copy.querySelectorAll('video,audio,iframe,input[type=file]').forEach(v => v.remove());
    copy.style.width = W + 'px'; copy.style.height = H + 'px';
    const shot = h('div', { class: 'shot' }, copy);
    const card = h('div', { class: 'card', 'data-task': task.id },
      h('div', { class: 'title' }, appArt(task.id), app.name, iconBtn('x', 'Close ' + app.name, e => { e.stopPropagation(); dismiss(); })), shot);
    card.addEventListener('click', () => OS.launch(task.id));
    const dismiss = () => { card.style.transform = 'translateY(-120%)'; card.style.opacity = 0; setTimeout(() => { OS.kill(task.id); card.remove(); if (!OS.tasks.length) { closePanels(); OS.home(); } }, 200); };
    drag(card, {
      move: (dx, dy) => { if (dy < 0) { card.style.transform = `translateY(${dy}px)`; card.style.opacity = 1 + dy / 400; } },
      end: (dx, dy) => { if (dy < -100) dismiss(); else card.style.transform = card.style.opacity = ''; }
    });
    cards.append(card);
    const scale = card.clientWidth / W;
    copy.style.transform = `scale(${scale})`;
    shot.style.height = H * scale + 'px';
  }
  cards.scrollLeft = cards.scrollWidth;
}
function openRecents() {
  if (isLocked()) return;
  closeShade(); closeDrawer();
  OS.pauseCurrent();
  recents.classList.add('open'); device.classList.add('recents-open');
  renderRecents();
}
function closeRecents() { recents.classList.remove('open'); device.classList.remove('recents-open'); }
function closePanels() { closeShade(); closeDrawer(); closeRecents(); }
UI.closePanels = closePanels;
function resumeCurrent() { OS.tasks.find(t => t.id === OS.current)?.instance?.resume?.(); }
function goBack() {
  if (stack.length) return stack[stack.length - 1](null);
  if (isLocked()) { if (authShown) { authShown = false; renderLock(); } return; }
  if (isOpen(shade)) return closeShade();
  if (recents.classList.contains('open')) { closeRecents(); return resumeCurrent(); }
  if (isOpen($('drawer'))) return closeDrawer();
  if (!OS.current) return;
  if (OS.tasks.find(t => t.id === OS.current)?.instance?.back?.()) return;
  OS.home();
}
function goHome() {
  if (isLocked()) return;
  while (stack.length) stack[stack.length - 1](null);
  const alreadyHome = !OS.current && !isOpen($('drawer')) && !isOpen(shade) && !recents.classList.contains('open');
  closePanels(); OS.home();
  if (alreadyHome) showPage(0);
}
function toggleRecents() { if (recents.classList.contains('open')) { closeRecents(); resumeCurrent(); } else openRecents(); }
const navbar = $('navbar');
function renderNav() {
  const gesture = state.nav === 'gesture';
  navbar.classList.toggle('gesture', gesture); device.classList.toggle('gesture-nav', gesture);
  if (gesture) navbar.replaceChildren(h('div', { class: 'pill', title: 'Swipe up: Home · Swipe up and hold: Recents · Swipe sideways: Back' }));
  else navbar.replaceChildren(
    h('button', { 'aria-label': 'Back', onclick: goBack }, icon('tri')),
    h('button', { 'aria-label': 'Home', onclick: goHome }, icon('home')),
    h('button', { 'aria-label': 'Recent apps', onclick: toggleRecents }, icon('square')));
}
drag(navbar, {
  start: () => state.nav === 'gesture',
  end: (dx, dy, e, ms) => {
    if (dy < -30) { if (ms > 350 || dy < -220) openRecents(); else goHome(); }
    else if (Math.abs(dx) > 50) goBack();
  }
});
/* edge swipe = back in gesture mode */
device.addEventListener('pointerdown', e => {
  if (state.nav !== 'gesture' || isLocked()) return;
  const r = device.getBoundingClientRect(), x = e.clientX - r.left;
  if (x > 22 && x < r.width - 22) return;
  const up = ev => { removeEventListener('pointerup', up); if (Math.abs(ev.clientX - e.clientX) > 60 && Math.abs(ev.clientY - e.clientY) < 80) goBack(); };
  addEventListener('pointerup', up);
}, true);
addEventListener('keydown', e => {
  if (isLocked()) {
    if ($('screenoff').style.display === 'block') { $('screenoff').click(); return; }
    if (!authShown && (e.key === 'Enter' || e.key === 'ArrowUp')) { e.preventDefault(); swipeUnlock(); }
    else if (authShown && state.lock.type === 'pin') {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('del');
      else if (e.key === 'Enter') { e.preventDefault(); press('ok'); }
    }
    return;
  }
  if (e.key === 'Escape') goBack();
});

/* ---------- reactions ---------- */
OS.on('window', () => { device.classList.toggle('in-app', !!OS.current); if (!OS.current) renderWidgets(); });
OS.on('apps', () => { renderHome(); renderDrawer(); });
OS.on('notifications', () => { if (OS.ready && !device.querySelector('.ghost')) renderHome(); renderStatus(); if (isOpen(shade)) renderShade(); if (isLocked() && !authShown) renderLock(); });
function hideHeads(el) { if (!el.isConnected || el.classList.contains('gone')) return; el.classList.add('gone'); setTimeout(() => el.remove(), 260); }
OS.on('headsup', n => {
  if (isLocked() || isOpen(shade)) return;
  const el = notifCard(n, () => { hideHeads(el); OS.launch(n.appId); });
  el.dataset.nid = n.id; el.querySelector('.ib')?.addEventListener('click', () => hideHeads(el));
  $('headsup').replaceChildren(el);
  let t = setTimeout(() => hideHeads(el), 5000);
  el.addEventListener('pointerenter', () => clearTimeout(t)); el.addEventListener('pointerleave', () => { t = setTimeout(() => hideHeads(el), 2500); });
});
OS.on('notifications', () => { document.querySelectorAll('#headsup .notif').forEach(el => { if (!state.notifications.some(n => String(n.id) === el.dataset.nid)) hideHeads(el); }); });
OS.on('settings', key => {
  if (key === 'wallpaper') applyWallpaper();
  if (key === 'dark' || key === 'accent') applyTheme();
  applyDisplay(); renderStatus();
  if (key === 'nav') renderNav();
  if (['cols', 'fontScale', 'nav', 'themedIcons', 'iconShape'].includes(key)) renderHome();
  if (['unit', 'wifi', 'airplane', 'weather'].includes(key)) renderWidgets();
  if (key === 'themedIcons') renderDrawer();
  if (isOpen(shade)) {
    if (key === 'brightness' || key === 'volume') shade.querySelectorAll('input[data-key]').forEach(i => { i.value = state[i.dataset.key]; });
    else renderShade();
  }
});
let minute = -1;
setInterval(() => {
  const m = new Date().getMinutes();
  if (m === minute) return;
  minute = m; renderStatus(); renderWidgets();
  if (isLocked() && !authShown) renderLock();
}, 1000);

Object.assign(UI, { h, icon, iconBtn, toggle, drag, appArt, artFor, drawIcon, openDrawer, openShade, openRecents, goBack, goHome, fmtTime, fmtDate });

/* ---------- boot ---------- */
async function seed() {
  const c = h('canvas', { width: 720, height: 960 });
  for (const kind of ['dunes', 'aurora', 'bloom']) {
    paintWallpaper(c, kind);
    await FS.write(`${ROOT}/Pictures/${kind}.jpg`, c.toDataURL('image/jpeg', .85), 'image/jpeg');
  }
  await FS.write(`${ROOT}/Documents/Welcome.txt`, 'Welcome to Arnold OS\n\n• Swipe up for all apps\n• Swipe down from the top for Quick Settings\n• Long-press an app for options, or drag it to rearrange\n• Get more apps in the App Store');
  state.seeded = true;
  OS.save();
}
document.addEventListener('DOMContentLoaded', async () => {
  try {
    await FS.init();
    Object.keys(state.installed).forEach(n => OS.store.register(n));
    (state.hostApps || []).forEach(OS.registerHostApp);
    const first = !state.seeded;
    if (first) await seed();
    applyDisplay(); applyWallpaper(); renderNav(); renderHome(); renderStatus();
    lock();
    setTimeout(() => document.getElementById('boot')?.remove(), 900);
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(e => console.warn('Offline install unavailable', e));
    if (first) OS.notify({ appId: 'settings', title: 'Welcome', text: 'Set a screen lock and pick your style in Settings.' });
    OS.ready = true;
  } catch (e) {
    console.error(e);
    document.body.textContent = 'The OS could not start: ' + e.message;
    document.body.style.color = '#fff';
  }
});
})();
