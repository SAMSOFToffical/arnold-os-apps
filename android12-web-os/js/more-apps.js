/* more-apps.js - Calendar, Contacts, Music, Recorder, Converter, Terminal, Habits */
'use strict';
(() => {
const { state, fs: FS, ROOT, ui: UI, kit } = OS;
const { h, icon, iconBtn, guard, toast } = Object.assign({}, UI);
const { bar, content, list, row, readAsDataURL } = kit;
const pad = n => String(n).padStart(2, '0');
const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const empty = text => h('div', { class: 'empty' }, text);
/* small form dialog: fields are [key, label, type] */
function form(title, fields, values = {}) {
  const inputs = fields.map(([key, label, type = 'text']) => h('input', { class: 'field', type, name: key, placeholder: label, 'aria-label': label, value: values[key] || '' }));
  return UI.modal(close => h('form', { class: 'dialog', style: 'padding:0', onsubmit: e => { e.preventDefault(); close(Object.fromEntries(inputs.map(i => [i.name, i.value.trim()]))); } },
    h('h3', {}, title), inputs, h('div', { class: 'actions' }, h('button', { class: 'btn text', type: 'button', onclick: () => close() }, 'Cancel'), h('button', { class: 'btn' }, 'Save'))));
}

/* ---------- Calendar ---------- */
const calData = OS.appData('calendar');
setInterval(() => {
  if (!OS.ready) return;
  const events = calData.get('events', []);
  const due = events.filter(e => e.time && !e.notified && Date.now() >= new Date(`${e.date}T${e.time}`).getTime());
  if (!due.length) return;
  due.forEach(e => { e.notified = true; });
  calData.set('events', events);
  due.forEach(e => OS.notify({ appId: 'calendar', title: e.title, text: `${e.date} ${e.time}` }));
}, 2000);
function calendar(ctx) {
  let month = new Date(), selected = dayKey(new Date());
  month.setDate(1);
  function render() {
    const events = calData.get('events', []), y = month.getFullYear(), m = month.getMonth();
    const cells = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(d => h('b', {}, d));
    for (let i = 0; i < month.getDay(); i++) cells.push(h('span'));
    for (let d = 1; d <= new Date(y, m + 1, 0).getDate(); d++) {
      const key = dayKey(new Date(y, m, d));
      cells.push(h('button', { class: [key === selected && 'on', key === dayKey(new Date()) && 'today', events.some(e => e.date === key) && 'has'].filter(Boolean).join(' '), 'data-date': key, onclick: () => { selected = key; render(); } }, d));
    }
    const edit = async existing => {
      const v = await form(existing ? 'Edit event' : 'New event', [['title', 'Title'], ['date', 'Date', 'date'], ['time', 'Reminder time (optional)', 'time']], existing || { date: selected });
      if (!v) return;
      if (!v.title || !v.date) return toast('An event needs a title and a date');
      const past = v.time && new Date(`${v.date}T${v.time}`).getTime() < Date.now();
      calData.set('events', [...calData.get('events', []).filter(e => e.id !== existing?.id), Object.assign(v, { id: existing?.id || Date.now(), notified: !!past })]);
      selected = v.date; month = new Date(v.date + 'T00:00'); month.setDate(1); render();
    };
    const todays = events.filter(e => e.date === selected).sort((a, b) => a.time.localeCompare(b.time));
    const shift = n => { month = new Date(y, m + n, 1); render(); };
    ctx.root.replaceChildren(
      bar(month.toLocaleDateString([], { month: 'long', year: 'numeric' }), null, iconBtn('back', 'Previous month', () => shift(-1)), (() => { const b = iconBtn('back', 'Next month', () => shift(1)); b.firstChild.style.transform = 'scaleX(-1)'; return b; })(), iconBtn('plus', 'New event', () => edit())),
      content(h('div', { class: 'cal' }, cells), h('h2', {}, selected),
        todays.length ? list(todays.map(e => row('clock', e.title, e.time || 'All day', () => edit(e), iconBtn('trash', 'Delete ' + e.title, ev => { ev.stopPropagation(); calData.set('events', calData.get('events', []).filter(x => x.id !== e.id)); render(); })))) : empty('No events'),
        h('p', { class: 'muted' }, 'Reminders appear while this page is open.')));
  }
  const show = args => { if (!args?.date) return render(); selected = args.date; month = new Date(args.date + 'T00:00'); month.setDate(1); render(); };
  show(ctx.args);
  return { open: show, resume: render };
}

/* ---------- Contacts ---------- */
function contacts(ctx) {
  let query = ctx.args?.query || '';
  const all = () => ctx.data.get('people', []);
  const save = people => { ctx.data.set('people', people.sort((a, b) => a.name.localeCompare(b.name))); render(); };
  async function edit(p) {
    const v = await form(p ? 'Edit contact' : 'New contact', [['name', 'Name'], ['phone', 'Phone', 'tel'], ['email', 'Email', 'email'], ['note', 'Note']], p);
    if (!v) return;
    if (!v.name) return toast('A contact needs a name');
    save([...all().filter(x => x.id !== p?.id), Object.assign(v, { id: p?.id || Date.now() })]);
  }
  function exportCards() {
    if (!all().length) return toast('No contacts to export');
    const clean = s => String(s || '').replace(/[\r\n]+/g, ' ').replace(/([,;\\])/g, '\\$1');
    const text = all().map(p => ['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + clean(p.name), 'TEL:' + clean(p.phone), 'EMAIL:' + clean(p.email), 'NOTE:' + clean(p.note), 'END:VCARD'].join('\r\n')).join('\r\n');
    guard(async () => { await FS.write(FS.unique(ROOT + '/Documents/contacts.vcf'), text, 'text/vcard'); toast('Saved to Documents'); });
  }
  const box = h('div');
  function paint() {
    const found = all().filter(p => (p.name + p.phone + p.email).toLowerCase().includes(query.toLowerCase()));
    box.replaceChildren(found.length ? list(found.map(p => row(h('div', { class: 'art' }, UI.drawIcon(p.name)), p.name, [p.phone, p.email].filter(Boolean).join(' · '), () => edit(p),
      iconBtn('trash', 'Delete ' + p.name, async e => { e.stopPropagation(); if (await UI.confirm(`Delete ${p.name}?`, '', 'Delete')) save(all().filter(x => x.id !== p.id)); })))) : empty('No contacts'));
  }
  function render() {
    ctx.root.replaceChildren(bar('Contacts', null, iconBtn('down', 'Export vCard', exportCards), iconBtn('plus', 'New contact', () => edit())),
      content(h('input', { class: 'search', placeholder: 'Search contacts', value: query, style: 'margin-bottom:12px', oninput: e => { query = e.target.value; paint(); } }), box));
    paint();
  }
  render();
  return { open: args => { query = args.query || ''; render(); } };
}

/* ---------- Music ---------- */
function music(ctx) {
  const audio = new Audio();
  let current = null, shuffle = false, repeat = false, view = 'All songs', queue = [];
  const lists = () => ctx.data.get('lists', {});
  const songs = () => FS.walk(ROOT).filter(n => n.mime.startsWith('audio/')).sort((a, b) => FS.base(a.path).localeCompare(FS.base(b.path)));
  const shown = () => view === 'All songs' ? songs() : (lists()[view] || []).map(p => FS.stat(p)).filter(Boolean);
  const seek = h('input', { type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Seek', oninput: () => { if (Number.isFinite(audio.duration)) audio.currentTime = seek.value / 1000 * audio.duration; } });
  const title = h('b', {}, 'Nothing playing');
  const playBtn = h('button', { class: 'btn', onclick: () => { if (!current) return play(shown()[0]?.path); if (audio.paused) audio.play(); else audio.pause(); } }, 'Play');
  const volume = () => { audio.volume = state.volume / 100; };
  function play(path) {
    if (!path || !FS.exists(path)) return toast('No songs yet. Import one, or export a loop from Synth Wave.');
    if (!queue.includes(path)) queue = shown().map(n => n.path);
    current = path; audio.src = FS.read(path); volume();
    audio.play().catch(() => toast('This file cannot be played'));
    title.textContent = FS.base(path); render();
  }
  function step(d) {
    queue = queue.filter(p => FS.exists(p));
    if (!queue.length) return;
    let i = queue.indexOf(current) + d;
    if (shuffle && queue.length > 1) do i = Math.floor(Math.random() * queue.length); while (queue[i] === current);
    play(queue[(i + queue.length) % queue.length]);
  }
  audio.onplay = audio.onpause = () => { playBtn.textContent = audio.paused ? 'Play' : 'Pause'; ctx.keepAwake(false); };
  audio.ontimeupdate = () => { if (Number.isFinite(audio.duration)) seek.value = audio.currentTime / audio.duration * 1000; };
  audio.onended = () => { if (repeat) play(current); else if (shuffle || queue.indexOf(current) < queue.length - 1) step(1); };
  function addTo(path) {
    UI.menu('Add to playlist', Object.keys(lists()).map(n => [n, 'plus', () => { const l = lists(); if (!l[n].includes(path)) l[n].push(path); ctx.data.set('lists', l); toast('Added'); }]).concat([['New playlist…', 'edit', async () => {
      const n = (await UI.prompt('Playlist name'))?.trim();
      if (!n || n === 'All songs') return;
      const l = lists(); l[n] = [...(l[n] || []), path]; ctx.data.set('lists', l); render();
    }]]));
  }
  const body = h('div', { class: 'content' });
  function render() {
    const names = ['All songs', ...Object.keys(lists())];
    if (!names.includes(view)) view = 'All songs';
    body.replaceChildren(...[
      h('div', { class: 'chips', style: 'margin-bottom:10px' }, names.map(n => h('button', { class: 'chip' + (n === view ? ' on' : ''), onclick: () => { view = n; queue = []; render(); } }, n))),
      shown().length ? list(shown().map(n => row('vol', h(n.path === current ? 'b' : 'span', {}, FS.base(n.path)), null, () => { queue = shown().map(x => x.path); play(n.path); },
        view === 'All songs' ? iconBtn('plus', 'Add to playlist ' + FS.base(n.path), e => { e.stopPropagation(); addTo(n.path); })
          : iconBtn('x', 'Remove from playlist', e => { e.stopPropagation(); const l = lists(); l[view] = l[view].filter(p => p !== n.path); ctx.data.set('lists', l); render(); })))) : empty('No songs here'),
      view !== 'All songs' ? h('button', { class: 'btn text', onclick: () => { const l = lists(); delete l[view]; ctx.data.set('lists', l); render(); } }, 'Delete playlist') : null].filter(Boolean));
  }
  const chip = (label, get, set) => { const b = h('button', { class: 'chip', onclick: () => { set(!get()); b.classList.toggle('on', get()); } }, label); return b; };
  ctx.root.append(bar('Music', null, iconBtn('upload', 'Import songs', () => guard(async () => {
    for (const f of await UI.pickFiles('audio/*', { multiple: true })) await FS.write(FS.unique(`${ROOT}/Music/${f.name}`), await readAsDataURL(f), f.type || 'audio/mpeg');
    render();
  }))), body, h('div', { style: 'padding:8px 14px;background:var(--surface2)' }, title, h('div', { class: 'slider' }, seek),
    h('div', { class: 'center', style: 'margin:0' }, chip('Shuffle', () => shuffle, v => { shuffle = v; }), h('button', { class: 'chip', onclick: () => step(-1) }, '⏮'), playBtn, h('button', { class: 'chip', onclick: () => step(1) }, '⏭'), chip('Repeat', () => repeat, v => { repeat = v; }))));
  ctx.onCleanup(OS.on('settings', volume));
  ctx.onCleanup(OS.on('fs', render));
  render();
  return { destroy() { audio.pause(); audio.removeAttribute('src'); } };
}

/* ---------- Recorder ---------- */
function recorder(ctx) {
  let media = null, stream = null, started = 0, timer = 0, dead = false;
  const time = h('div', { class: 'huge' }, '00:00');
  const btn = h('button', { class: 'btn', onclick: () => media ? stop() : start() }, 'Record');
  const box = h('div');
  async function start() {
    btn.disabled = true;
    try {
      if (!window.MediaRecorder || !navigator.mediaDevices?.getUserMedia) throw new Error('Recording is not supported here');
      if (!(await OS.perms.request('recorder', 'microphone'))) throw new Error('Microphone permission denied');
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (dead) return stream.getTracks().forEach(t => t.stop());
      const parts = [], rec = media = new MediaRecorder(stream);
      rec.ondataavailable = e => parts.push(e.data);
      rec.onstop = () => guard(async () => {
        const type = (rec.mimeType || 'audio/webm').split(';')[0];
        const url = await readAsDataURL(new Blob(parts, { type }));
        const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        await FS.write(FS.unique(`${ROOT}/Music/Recordings/recording_${Date.now()}.${ext}`), url, type);
        toast('Saved to Music/Recordings'); render();
      });
      rec.start(); started = Date.now(); btn.textContent = 'Stop'; ctx.keepAwake(true);
      timer = setInterval(() => { const s = (Date.now() - started) / 1000 | 0; time.textContent = `${pad(s / 60 | 0)}:${pad(s % 60)}`; if (s >= 600) stop(); }, 250);
    } catch (e) { toast(e.name === 'NotFoundError' ? 'No microphone found' : e.name === 'NotAllowedError' ? 'The browser blocked the microphone' : e.message); }
    finally { btn.disabled = false; }
  }
  function stop() {
    clearInterval(timer);
    if (media && media.state !== 'inactive') media.stop();
    stream?.getTracks().forEach(t => t.stop());
    media = stream = null; btn.textContent = 'Record'; time.textContent = '00:00'; ctx.keepAwake(false);
  }
  function render() {
    const clips = FS.walk(ROOT + '/Music/Recordings').sort((a, b) => b.mtime - a.mtime);
    box.replaceChildren(clips.length ? list(clips.map(n => h('div', { class: 'item', style: 'flex-wrap:wrap' }, h('span', { class: 'grow' }, FS.base(n.path)),
      iconBtn('trash', 'Delete recording', () => guard(async () => { if (await kit.confirmDelete(n.path)) render(); })),
      h('audio', { controls: true, src: n.data, style: 'width:100%' })))) : empty('No recordings'));
  }
  ctx.root.append(bar('Recorder'), content(time, h('div', { class: 'center' }, btn), box));
  render();
  return { destroy() { dead = true; stop(); }, resume: render };
}

/* ---------- Converter ---------- */
const UNITS = {
  Length: { Meter: 1, Kilometer: 1000, Centimeter: .01, Mile: 1609.344, Foot: .3048, Inch: .0254 },
  Weight: { Kilogram: 1, Gram: .001, Pound: .45359237, Ounce: .028349523125 },
  Volume: { Liter: 1, Milliliter: .001, 'Gallon (US)': 3.785411784, 'Cup (US)': .2365882365 },
  Speed: { 'm/s': 1, 'km/h': 1 / 3.6, mph: .44704, Knot: .514444 },
  Data: { Byte: 1, KB: 1024, MB: 1048576, GB: 1073741824 },
  Temperature: { Celsius: 0, Fahrenheit: 0, Kelvin: 0 }
};
function convert(kind, v, from, to) {
  if (kind !== 'Temperature') return v * UNITS[kind][from] / UNITS[kind][to];
  const c = from === 'Fahrenheit' ? (v - 32) * 5 / 9 : from === 'Kelvin' ? v - 273.15 : v;
  return to === 'Fahrenheit' ? c * 9 / 5 + 32 : to === 'Kelvin' ? c + 273.15 : c;
}
function converter(ctx) {
  let kind = ctx.data.get('kind', 'Length');
  function render() {
    const names = Object.keys(UNITS[kind]);
    const out = h('div', { class: 'huge', 'data-out': '1', style: 'overflow-wrap:anywhere' });
    const input = h('input', { class: 'field', type: 'number', value: 1, 'aria-label': 'Value', oninput: () => update() });
    const select = (label, i) => h('select', { class: 'field', 'aria-label': label, onchange: () => update() }, names.map((n, j) => h('option', { value: n, selected: j === i }, n)));
    const from = select('From', 0), to = select('To', 1);
    const update = () => { out.textContent = input.value === '' ? '—' : String(Number(convert(kind, +input.value, from.value, to.value).toPrecision(10))); };
    ctx.root.replaceChildren(bar('Converter'), content(h('div', { class: 'chips' }, Object.keys(UNITS).map(k => h('button', { class: 'chip' + (k === kind ? ' on' : ''), onclick: () => { kind = k; ctx.data.set('kind', k); render(); } }, k))),
      h('div', { style: 'display:flex;flex-direction:column;gap:10px;margin-top:20px' }, input, from, h('div', { style: 'text-align:center' }, 'to'), to), out));
    update();
  }
  render();
  return {};
}

/* ---------- Terminal (works on the virtual file system only) ---------- */
function terminal(ctx) {
  let cwd = ROOT, past = [], at = 0;
  const out = h('div'), input = h('input', { 'aria-label': 'Command', autocomplete: 'off', autocapitalize: 'off', spellcheck: false });
  const prompt = h('span');
  const screen = h('div', { class: 'term', onclick: () => { if (!String(getSelection())) input.focus(); } }, out, h('form', { style: 'display:flex;gap:6px', onsubmit: e => { e.preventDefault(); run(input.value); input.value = ''; } }, prompt, input));
  const short = p => p === ROOT ? '~' : p.startsWith(ROOT + '/') ? '~' + p.slice(ROOT.length) : p;
  const print = text => { out.append(h('div', {}, text)); while (out.children.length > 300) out.firstChild.remove(); };
  /* everything stays inside shared storage */
  function resolve(arg = '~') {
    const parts = (arg.startsWith('~') ? ROOT + arg.slice(1) : arg.startsWith('/') ? arg : cwd + '/' + arg).split('/');
    const stack = [];
    for (const p of parts) { if (p === '..') stack.pop(); else if (p && p !== '.') stack.push(p); }
    const path = '/' + stack.join('/');
    if (path !== ROOT && !path.startsWith(ROOT + '/')) throw new Error('Outside internal storage');
    return path;
  }
  const need = path => { const n = FS.stat(path); if (!n) throw new Error('No such file or folder'); return n; };
  const parentOk = path => { if (FS.stat(FS.parent(path))?.type !== 'dir') throw new Error('No such folder'); };
  const target = (from, to) => FS.stat(to)?.type === 'dir' ? FS.join(to, FS.base(from)) : to;
  const COMMANDS = {
    help: () => 'ls [dir]  cd <dir>  pwd  cat <file>  mkdir <dir>  touch <file>\necho text > file  cp <a> <b>  mv <a> <b>  rm <path> (to recycle bin)\ntree  date  clear  open <app>',
    pwd: () => cwd,
    date: () => new Date().toString(),
    clear: () => { out.replaceChildren(); },
    ls: ([d]) => { const p = resolve(d || '.'); if (need(p).type !== 'dir') return FS.base(p); return FS.list(p).map(n => FS.base(n.path) + (n.type === 'dir' ? '/' : '')).join('\n') || '(empty)'; },
    cd: ([d]) => { const p = resolve(d); if (need(p).type !== 'dir') throw new Error('Not a folder'); cwd = p; },
    cat: ([f]) => { const n = need(resolve(f)); if (n.type === 'dir') throw new Error('That is a folder'); return n.data.startsWith('data:') ? `(binary file, ${n.mime})` : n.data; },
    mkdir: async ([d]) => { if (!d) throw new Error('Name required'); const p = resolve(d); parentOk(p); if (FS.exists(p)) throw new Error('Already exists'); await FS.mkdir(p); },
    touch: async ([f]) => { if (!f) throw new Error('Name required'); const p = resolve(f); parentOk(p); if (!FS.exists(p)) await FS.write(p, ''); },
    cp: async ([a, b]) => { if (!b) throw new Error('Usage: cp from to'); const from = resolve(a); await FS.transfer(from, target(from, resolve(b)), true); },
    mv: async ([a, b]) => { if (!b) throw new Error('Usage: mv from to'); const from = resolve(a); if (from === ROOT) throw new Error('Cannot move that'); await FS.transfer(from, target(from, resolve(b))); },
    rm: async ([f]) => { if (!f) throw new Error('Name required'); const p = resolve(f); need(p); if (p === ROOT || cwd === p || cwd.startsWith(p + '/')) throw new Error('Cannot remove that'); await FS.trash(p); },
    tree: () => { const walk = (d, pre) => FS.list(d).flatMap(n => [pre + FS.base(n.path), ...(n.type === 'dir' ? walk(n.path, pre + '  ') : [])]); return walk(cwd, '').join('\n') || '(empty)'; },
    open: ([name]) => { const app = [...OS.apps.values()].find(a => a.name.toLowerCase() === String(name).toLowerCase()); if (!app) throw new Error('No such app'); OS.launch(app.id); }
  };
  async function run(line) {
    print(`${short(cwd)} $ ${line}`);
    if (line.trim()) { past.push(line); at = past.length; }
    try {
      const echo = line.match(/^\s*echo\s+(.*?)(?:\s*(>>?)\s*("[^"]*"|\S+))?\s*$/);
      if (echo) {
        const text = echo[1].replace(/^(["'])(.*)\1$/, '$2');
        if (!echo[2]) print(text);
        else {
          const p = resolve(echo[3].replace(/"/g, '')); parentOk(p);
          const old = echo[2] === '>>' && FS.exists(p) ? FS.read(p) : '';
          if (old.startsWith('data:')) throw new Error('Cannot append to a binary file');
          await FS.write(p, old + text + '\n');
        }
      } else {
        const [cmd, ...args] = (line.match(/"[^"]*"|\S+/g) || []).map(a => a.replace(/"/g, ''));
        if (cmd) {
          if (!Object.hasOwn(COMMANDS, cmd)) throw new Error(`${cmd}: command not found`);
          const result = await COMMANDS[cmd](args);
          if (result) print(result);
        }
      }
    } catch (e) { print(e.message); }
    prompt.textContent = short(cwd) + ' $';
    screen.scrollTop = screen.scrollHeight;
  }
  input.addEventListener('keydown', e => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault(); at = Math.max(0, Math.min(past.length, at + (e.key === 'ArrowUp' ? -1 : 1))); input.value = past[at] || '';
  });
  prompt.textContent = '~ $';
  print('Type "help" for commands.');
  ctx.root.append(bar('Terminal'), screen);
  setTimeout(() => input.focus(), 100);
  return {};
}

/* ---------- Habits ---------- */
function habits(ctx) {
  const all = () => ctx.data.get('habits', []);
  const save = v => { ctx.data.set('habits', v); render(); };
  const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
  const streak = done => { let n = done.includes(dayKey(new Date())) ? 0 : 1, count = 0; while (done.includes(dayKey(daysAgo(n++)))) count++; return count; };
  function render() {
    ctx.root.replaceChildren(bar('Habits', null, iconBtn('plus', 'New habit', async () => { const n = (await UI.prompt('Habit'))?.trim(); if (n) save([...all(), { id: Date.now(), name: n, done: [] }]); })),
      content(all().length ? all().map(x => h('div', { class: 'list' }, h('div', { class: 'item', style: 'flex-wrap:wrap' },
        h('span', { class: 'grow' }, x.name, h('small', {}, `Streak: ${streak(x.done)}`)),
        iconBtn('trash', 'Delete ' + x.name, async () => { if (await UI.confirm(`Delete ${x.name}?`, '', 'Delete')) save(all().filter(y => y.id !== x.id)); }),
        h('div', { class: 'chips', style: 'width:100%' }, [6, 5, 4, 3, 2, 1, 0].map(n => {
          const key = dayKey(daysAgo(n)), on = x.done.includes(key);
          return h('button', { class: 'chip' + (on ? ' on' : ''), style: 'padding:6px 8px', 'aria-label': `${x.name} ${key}`, 'aria-pressed': String(on), onclick: () => save(all().map(y => y.id === x.id ? Object.assign(y, { done: on ? y.done.filter(d => d !== key) : [...y.done, key] }) : y)) }, daysAgo(n).toLocaleDateString([], { weekday: 'narrow' }) + (on ? ' ✓' : ''));
        }))))) : empty('Add a habit to start a streak')));
  }
  render();
  return { resume: render };
}

const APPS = [
  ['calendar', 'Calendar', 'clock', 4, calendar], ['contacts', 'Contacts', 'apps', 190, contacts], ['music', 'Music', 'vol', 320, music],
  ['recorder', 'Recorder', 'vol', 0, recorder, ['microphone']], ['converter', 'Converter', 'flip', 100, converter],
  ['terminal', 'Terminal', 'display', 150, terminal], ['habits', 'Habits', 'check', 260, habits]
];
APPS.forEach(([id, name, glyph, hue, mount, permissions = []]) => OS.registerSystemApp({ id, name, glyph, hue, mount, permissions }));
/* once: put the new apps in a folder on the second page */
if (!state.addedTools) {
  state.addedTools = true;
  state.folders = Object.assign(state.folders || {}, { 'folder:tools': { name: 'Tools', apps: APPS.map(a => a[0]) } });
  if (!state.pages[1]) state.pages[1] = [];
  state.pages[1].push('folder:tools');
  OS.save();
}
})();
