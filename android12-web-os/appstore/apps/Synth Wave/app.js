/* Synth Wave - 16 step sequencer and visualizer (Web Audio) */
OS.registerApp(ctx => {
  const { h, toast } = Object.assign({}, OS.ui);
  const TRACKS = ['Kick', 'Snare', 'Hat', 'Bass', 'Lead'];
  const BASS = [55, 55, 55, 55, 43.65, 43.65, 43.65, 43.65, 65.41, 65.41, 65.41, 65.41, 49, 49, 49, 49];
  const LEAD = [440, 523.25, 659.25, 880, 349.23, 440, 523.25, 698.46, 523.25, 659.25, 783.99, 1046.5, 392, 493.88, 587.33, 783.99];
  const row = s => [...s].map(c => c === 'x' ? 1 : 0);
  const PRESETS = {
    Outrun: ['x...x...x...x...', '....x.......x...', '..x...x...x...x.', 'x.xxx.xxx.xxx.xx', '...x..x....x..x.'],
    Night: ['x.......x.x.....', '....x.......x..x', 'x.x.x.x.x.x.x.x.', 'x...x...x...x...', 'x..x..x.x..x..x.'],
    Drive: ['x..x..x.x..x..x.', '....x.......x...', 'xxxxxxxxxxxxxxxx', '.xx..xx..xx..xx.', 'x.......x.......']
  };
  const preset = n => PRESETS[n].map(row);
  const saved = ctx.data.get('session', null);
  let pattern = saved?.pattern || preset('Outrun'), tempo = saved?.tempo || 104, muted = saved?.muted || [];
  let playing = false, step = 0, nextTime = 0, timer = 0, raf = 0, queue = [], shown = -1, active = true;
  const persist = () => ctx.data.set('session', { pattern, tempo, muted });

  let noise = null;
  function voice(ac, out, track, i, t) {
    const gain = ac.createGain();
    gain.connect(out);
    const env = (level, dur) => { gain.gain.setValueAtTime(level, t); gain.gain.exponentialRampToValueAtTime(.001, t + dur); };
    const osc = (type, freq, dur, dest) => { const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); o.connect(dest || gain); o.start(t); o.stop(t + dur); return o; };
    if (track === 0) { env(.9, .3); osc('sine', 150, .3).frequency.exponentialRampToValueAtTime(40, t + .2); }
    else if (track === 1 || track === 2) {
      if (!noise || noise.sampleRate !== ac.sampleRate) {
        noise = ac.createBuffer(1, ac.sampleRate / 2, ac.sampleRate);
        const d = noise.getChannelData(0);
        for (let k = 0; k < d.length; k++) d[k] = Math.random() * 2 - 1;
      }
      const src = ac.createBufferSource(), filter = ac.createBiquadFilter();
      src.buffer = noise;
      filter.type = 'highpass'; filter.frequency.value = track === 1 ? 1200 : 7000;
      src.connect(filter).connect(gain);
      env(track === 1 ? .5 : .22, track === 1 ? .2 : .06);
      src.start(t); src.stop(t + .25);
    } else {
      const filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(track === 3 ? 900 : 4000, t);
      filter.frequency.exponentialRampToValueAtTime(track === 3 ? 150 : 700, t + .25);
      filter.connect(gain);
      env(track === 3 ? .35 : .14, track === 3 ? .22 : .3);
      const f = track === 3 ? BASS[i] : LEAD[i];
      osc('sawtooth', f, .35, filter); osc(track === 3 ? 'square' : 'sawtooth', f * 1.007, .35, filter);
    }
  }
  const stepLength = () => 60 / tempo / 4;
  let bus = null, analyser = null;
  function engine() {
    const a = ctx.audio();
    if (!a) return null;
    if (!bus) { bus = a.ctx.createGain(); bus.gain.value = .7; analyser = a.ctx.createAnalyser(); analyser.fftSize = 128; bus.connect(analyser); analyser.connect(a.out); }
    return a.ctx;
  }
  function schedule(ac) {
    if (nextTime < ac.currentTime) nextTime = ac.currentTime + .05;
    while (nextTime < ac.currentTime + .15) {
      pattern.forEach((cells, track) => { if (cells[step] && !muted.includes(track)) voice(ac, bus, track, step, nextTime); });
      queue.push({ step, time: nextTime });
      nextTime += stepLength();
      step = (step + 1) % 16;
    }
  }
  function toggle() {
    if (playing) return stop();
    const ac = engine();
    if (!ac) return toast('This browser has no Web Audio support');
    playing = true; step = 0; queue = []; nextTime = ac.currentTime + .05;
    ctx.keepAwake(true);
    schedule(ac);
    timer = setInterval(() => schedule(ac), 25);
    playBtn.textContent = 'Stop';
  }
  function stop() {
    playing = false; clearInterval(timer); queue = []; shown = -1;
    ctx.keepAwake(false);
    playBtn.textContent = 'Play';
    mark();
  }

  const viz = h('canvas', { width: 400, height: 160, style: 'width:100%;border-radius:18px;display:block;background:#12002b' });
  const g = viz.getContext('2d');
  function visual(t) {
    raf = 0;
    if (!active) return;
    const data = new Uint8Array(64);
    if (analyser) analyser.getByteFrequencyData(data);
    const ac = playing && engine();
    while (ac && queue.length && queue[0].time <= ac.currentTime) { shown = queue.shift().step; mark(); }
    const energy = (data[1] + data[2] + data[3]) / 765;
    g.fillStyle = '#12002b'; g.fillRect(0, 0, 400, 160);
    g.fillStyle = '#ff4fa3'; g.beginPath(); g.arc(200, 90, 52 + energy * 14, Math.PI, 0); g.fill();
    g.fillStyle = '#12002b'; for (let i = 0; i < 5; i++) g.fillRect(100, 50 + i * 9, 200, 1 + i * .8);
    g.fillRect(0, 90, 400, 70);
    g.strokeStyle = '#8a2be2';
    for (let i = -8; i <= 8; i++) { g.beginPath(); g.moveTo(200 + i * 14, 90); g.lineTo(200 + i * 70, 160); g.stroke(); }
    for (let k = 0; k < 6; k++) { const y = 90 + Math.pow((k + (playing ? t / 600 % 1 : 0)) / 6, 2) * 70; g.beginPath(); g.moveTo(0, y); g.lineTo(400, y); g.stroke(); }
    for (let i = 0; i < 40; i++) {
      const v = data[i] / 255 * 80;
      g.fillStyle = `hsl(${180 + i * 4},100%,60%)`; g.fillRect(i * 10 + 1, 160 - v, 7, v);
    }
    raf = requestAnimationFrame(visual);
  }
  const gridEl = h('div', { style: 'display:flex;flex-direction:column;gap:6px;margin:12px 0' });
  function renderGrid() {
    gridEl.replaceChildren(...TRACKS.map((name, track) => h('div', { style: 'display:flex;gap:6px;align-items:stretch' },
      h('button', { class: 'chip' + (muted.includes(track) ? '' : ' on'), style: 'width:66px;padding:4px', title: 'Mute or unmute', onclick: () => { muted = muted.includes(track) ? muted.filter(x => x !== track) : [...muted, track]; persist(); renderGrid(); } }, name),
      h('div', { style: 'flex:1;display:grid;grid-template-columns:repeat(8,1fr);gap:3px' }, pattern[track].map((on, i) => h('button', {
        'data-step': i, 'aria-label': `${name} step ${i + 1}`, 'aria-pressed': String(!!on),
        style: `height:24px;border-radius:6px;background:${on ? `hsl(${300 - track * 45},85%,58%)` : i % 4 ? 'var(--surface2)' : 'var(--container)'}`,
        onclick: () => {
          pattern[track][i] = on ? 0 : 1; persist(); renderGrid();
          if (!on && !playing) { const ac = engine(); if (ac) voice(ac, bus, track, i, ac.currentTime); }
        }
      }))))));
    mark();
  }
  const mark = () => gridEl.querySelectorAll('[data-step]').forEach(b => { b.style.outline = +b.dataset.step === shown ? '2px solid var(--text)' : ''; });

  async function exportWav() {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) return toast('Export is not supported in this browser');
    const rate = 22050, bars = 2, length = stepLength() * 16 * bars;
    const off = new OAC(1, Math.ceil(rate * length), rate), master = off.createGain();
    master.gain.value = .6; master.connect(off.destination);
    for (let i = 0; i < 16 * bars; i++) pattern.forEach((cells, track) => { if (cells[i % 16] && !muted.includes(track)) voice(off, master, track, i % 16, i * stepLength()); });
    const samples = (await off.startRendering()).getChannelData(0);
    const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
    const word = (o, s) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
    word(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); word(8, 'WAVEfmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
    word(36, 'data'); view.setUint32(40, samples.length * 2, true);
    samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
    const url = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(new Blob([view], { type: 'audio/wav' })); });
    try {
      await ctx.saveFile(`${OS.ROOT}/Music/synthwave_${Date.now()}.wav`, url, 'audio/wav');
      toast('Loop exported to Music');
    } catch (e) { toast(e.message); }
  }

  const playBtn = h('button', { class: 'btn', onclick: toggle }, 'Play');
  const tempoLabel = h('span', {}, tempo + ' BPM');
  const tempoInput = h('input', { type: 'range', min: 60, max: 180, value: tempo, 'aria-label': 'Tempo', oninput: e => { tempo = +e.target.value; tempoLabel.textContent = tempo + ' BPM'; persist(); } });
  const load = p => { pattern = p.map(r => r.slice()); persist(); renderGrid(); };
  ctx.root.append(
    h('div', { class: 'bar' }, h('h1', {}, 'Synth Wave'), playBtn),
    h('div', { class: 'content' }, viz,
      h('label', { class: 'slider' }, tempoLabel, tempoInput), gridEl,
      h('h2', {}, 'Presets'),
      h('div', { class: 'chips' }, Object.keys(PRESETS).map(n => h('button', { class: 'chip', onclick: () => load(preset(n)) }, n)),
        h('button', { class: 'chip', onclick: () => load(TRACKS.map(() => Array(16).fill(0))) }, 'Clear')),
      h('h2', {}, 'My pattern'),
      h('div', { class: 'chips' },
        h('button', { class: 'btn tonal', onclick: () => { ctx.data.set('slot', { pattern, tempo }); toast('Pattern saved'); } }, 'Save'),
        h('button', { class: 'btn tonal', onclick: () => { const s = ctx.data.get('slot', null); if (!s) return toast('Nothing saved yet'); tempo = s.tempo; tempoInput.value = tempo; tempoLabel.textContent = tempo + ' BPM'; load(s.pattern); } }, 'Load'),
        h('button', { class: 'btn', onclick: exportWav }, 'Export WAV'))));
  ctx.listen(window, 'keydown', e => { if (e.code === 'Space') { e.preventDefault(); toggle(); } });
  renderGrid();
  raf = requestAnimationFrame(visual);
  /* music keeps playing in the background; only drawing stops */
  return {
    pause() { active = false; cancelAnimationFrame(raf); raf = 0; },
    resume() { if (active) return; active = true; raf = requestAnimationFrame(visual); },
    destroy() { active = false; cancelAnimationFrame(raf); stop(); bus?.disconnect(); analyser?.disconnect(); }
  };
});
