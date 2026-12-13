/* Star Defender - canvas arcade shooter with pixel sprites */
OS.registerApp(ctx => {
  const W = 360, H = 600;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  canvas.style.cssText = 'width:100%;height:100%;object-fit:contain;touch-action:none;background:#05021a;display:block';
  ctx.root.append(canvas);
  const g = canvas.getContext('2d');

  const sprite = (rows, colors) => {
    const c = document.createElement('canvas'), s = 4;
    c.width = rows[0].length * s; c.height = rows.length * s;
    const p = c.getContext('2d');
    rows.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') { p.fillStyle = colors[ch]; p.fillRect(x * s, y * s, s, s); } }));
    return c;
  };
  const SHIP = sprite(['....a....', '....a....', '...aba...', '...bbb...', '.a.aba.a.', '.aaaaaaa.', 'aaaaaaaaa', 'aa.c.c.aa', '...c.c...'], { a: '#3ce6ff', b: '#ff50aa', c: '#ffbe3c' });
  const BUG = sprite(['a.....a', '.a...a.', '.aaaaa.', 'aababaa', 'aaaaaaa', 'a.a.a.a'], { a: '#7dff6b', b: '#11131a' });
  const EYE = sprite(['..aaa..', '.aaaaa.', 'aabbbaa', 'aabcbaa', 'aabbbaa', '.aaaaa.', 'a.a.a.a'], { a: '#c07bff', b: '#fff', c: '#e5334f' });
  const BOSS = sprite(['....aaaaaaa....', '..aaaaaaaaaaa..', '.aabbaaaaabbaa.', 'aaabcaaaaacbaaa', 'aaaaaaaaaaaaaaa', 'a.aaadddddaaa.a', 'a..aa.d.d.aa..a', '..aa.......aa..'], { a: '#ff5a5a', b: '#fff', c: '#000', d: '#ffd23c' });

  const stars = Array.from({ length: 70 }, () => ({ x: Math.random() * W, y: Math.random() * H, v: 20 + Math.random() * 90 }));
  let mode = 'title', player, shots, enemies, foes, drops, sparks, score, lives, wave, cooldown, power, shield, last = 0, raf = 0, alive = true;
  const keys = new Set();
  const scores = () => ctx.data.get('scores', []);
  const sfx = (f, d, type) => OS.audio.tone(f, d, 0, type || 'square', .08);

  function start() {
    player = { x: W / 2, y: H - 70 };
    shots = []; foes = []; drops = []; sparks = [];
    score = 0; lives = 3; wave = 0; cooldown = 0; power = 0; shield = 2;
    mode = 'play';
    ctx.keepAwake(true);
    nextWave();
  }
  function nextWave() {
    wave++;
    enemies = [];
    if (wave % 5 === 0) enemies.push({ img: BOSS, x: W / 2, y: -40, tx: W / 2, ty: 110, hp: 30 + wave * 4, max: 30 + wave * 4, pts: 500, boss: true, t: 0 });
    else for (let r = 0; r < Math.min(2 + Math.floor(wave / 2), 5); r++) for (let c = 0; c < 6; c++) {
      const tough = r === 0 && wave > 1;
      enemies.push({ img: tough ? EYE : BUG, x: 50 + c * 52, y: -40 - r * 44, tx: 50 + c * 52, ty: 80 + r * 44, hp: tough ? 3 : 1, pts: tough ? 30 : 10, t: c * .4 + r });
    }
  }
  const burst = (x, y, color) => { for (let i = 0; i < 12; i++) sparks.push({ x, y, vx: (Math.random() - .5) * 220, vy: (Math.random() - .5) * 220, life: .5, color }); };
  function hit() {
    if (shield > 0) return;
    lives--; shield = 2; power = 0;
    burst(player.x, player.y, '#3ce6ff'); sfx(110, .4, 'sawtooth');
    if (!lives) over();
  }
  function over() {
    mode = 'over';
    ctx.keepAwake(false);
    const list = scores(), best = list[0]?.score || 0;
    list.push({ score, wave, date: new Date().toLocaleDateString() });
    ctx.data.set('scores', list.sort((a, b) => b.score - a.score).slice(0, 5));
    if (score > best && best > 0) ctx.notify('New high score!', `${score} points on wave ${wave}`);
  }
  function update(dt) {
    for (const s of stars) { s.y += s.v * dt; if (s.y > H) { s.y = 0; s.x = Math.random() * W; } }
    if (mode !== 'play') return;
    const speed = 300 * dt;
    if (keys.has('ArrowLeft') || keys.has('KeyA')) player.x -= speed;
    if (keys.has('ArrowRight') || keys.has('KeyD')) player.x += speed;
    if (keys.has('ArrowUp') || keys.has('KeyW')) player.y -= speed;
    if (keys.has('ArrowDown') || keys.has('KeyS')) player.y += speed;
    player.x = Math.max(20, Math.min(W - 20, player.x));
    player.y = Math.max(H * .4, Math.min(H - 30, player.y));
    shield -= dt; power -= dt; cooldown -= dt;
    if (cooldown <= 0) {
      cooldown = .24;
      (power > 0 ? [-120, 0, 120] : [0]).forEach(vx => shots.push({ x: player.x, y: player.y - 20, vx }));
      sfx(660, .04);
    }
    shots.forEach(s => { s.y -= 460 * dt; s.x += s.vx * dt; });
    for (const e of enemies) {
      e.t += dt;
      e.x = e.tx + Math.sin(e.t * (e.boss ? .9 : 1.5)) * (e.boss ? 120 : 22);
      e.y = Math.min(e.ty, e.y + 120 * dt);
      if (!e.boss && e.y >= e.ty) e.ty += (3 + wave) * dt;
      if (Math.random() < dt * (e.boss ? 2.2 : .05 + wave * .008)) {
        const aim = Math.atan2(player.y - e.y, player.x - e.x);
        (e.boss ? [-.3, 0, .3] : [0]).forEach(o => foes.push({ x: e.x, y: e.y + 12, vx: e.boss ? Math.cos(aim + o) * 180 : 0, vy: e.boss ? Math.sin(aim + o) * 180 : 150 + wave * 8 }));
      }
      for (const s of shots) {
        if (!s.dead && Math.abs(s.x - e.x) < e.img.width / 2 && Math.abs(s.y - e.y) < e.img.height / 2) {
          s.dead = true; e.hp--;
          if (e.hp <= 0 && !e.dead) {
            e.dead = true; score += e.pts; burst(e.x, e.y, '#ffd23c'); sfx(180, .15, 'sawtooth');
            if (e.boss || Math.random() < .07) drops.push({ x: e.x, y: e.y, kind: Math.random() < .3 ? 'life' : Math.random() < .6 ? 'power' : 'shield' });
          }
        }
      }
      if (!e.dead && Math.abs(e.x - player.x) < e.img.width / 2 + 10 && Math.abs(e.y - player.y) < e.img.height / 2 + 12) { hit(); if (!e.boss) e.dead = true; }
      if (e.y > H + 20) { e.dead = true; hit(); }
    }
    foes.forEach(f => { f.x += f.vx * dt; f.y += f.vy * dt; if (Math.hypot(f.x - player.x, f.y - player.y) < 14) { f.dead = true; hit(); } });
    drops.forEach(d => {
      d.y += 90 * dt;
      if (Math.hypot(d.x - player.x, d.y - player.y) < 26) {
        d.dead = true; sfx(990, .2, 'triangle');
        if (d.kind === 'life') lives = Math.min(5, lives + 1); else if (d.kind === 'power') power = 8; else shield = 7;
      }
    });
    sparks.forEach(p => { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; });
    shots = shots.filter(s => !s.dead && s.y > -10);
    foes = foes.filter(f => !f.dead && f.y < H && f.y > -10);
    drops = drops.filter(d => !d.dead && d.y < H);
    enemies = enemies.filter(e => !e.dead);
    sparks = sparks.filter(p => p.life > 0);
    if (mode === 'play' && !enemies.length) { score += wave * 50; nextWave(); }
  }
  const text = (t, y, size, color) => { g.fillStyle = color || '#fff'; g.font = `700 ${size}px monospace`; g.textAlign = 'center'; g.fillText(t, W / 2, y); };
  const draw = () => {
    g.fillStyle = '#05021a'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#ffffff99'; for (const s of stars) g.fillRect(s.x, s.y, s.v / 55, s.v / 40);
    if (mode === 'title') {
      text('STAR DEFENDER', 150, 32, '#3ce6ff');
      g.drawImage(SHIP, W / 2 - 36, 180, 72, 72);
      text('Tap or press Space to start', 300, 15);
      text('HIGH SCORES', 355, 17, '#ffbe3c');
      const list = scores();
      if (!list.length) text('none yet', 385, 14, '#999');
      list.forEach((s, i) => text(`${i + 1}. ${String(s.score).padStart(6)}  wave ${s.wave}`, 385 + i * 24, 15));
      return;
    }
    for (const e of enemies) g.drawImage(e.img, e.x - e.img.width / 2, e.y - e.img.height / 2);
    const boss = enemies.find(e => e.boss);
    if (boss) { g.fillStyle = '#400'; g.fillRect(60, 40, 240, 8); g.fillStyle = '#f55'; g.fillRect(60, 40, 240 * boss.hp / boss.max, 8); }
    g.drawImage(SHIP, player.x - 18, player.y - 18);
    if (shield > 0) { g.strokeStyle = '#3ce6ff99'; g.lineWidth = 2; g.beginPath(); g.arc(player.x, player.y, 27, 0, 7); g.stroke(); }
    g.fillStyle = '#fff36b'; for (const s of shots) g.fillRect(s.x - 2, s.y, 4, 12);
    g.fillStyle = '#ff6b9d'; for (const f of foes) { g.beginPath(); g.arc(f.x, f.y, 5, 0, 7); g.fill(); }
    for (const d of drops) {
      g.fillStyle = { life: '#ff4d6d', power: '#ffbe3c', shield: '#3ce6ff' }[d.kind];
      g.beginPath(); g.arc(d.x, d.y, 11, 0, 7); g.fill();
      g.fillStyle = '#000'; g.font = '700 13px monospace'; g.textAlign = 'center'; g.fillText({ life: '+', power: 'P', shield: 'S' }[d.kind], d.x, d.y + 5);
    }
    for (const p of sparks) { g.fillStyle = p.color; g.fillRect(p.x, p.y, 3, 3); }
    g.fillStyle = '#fff'; g.font = '700 15px monospace'; g.textAlign = 'left'; g.fillText(`SCORE ${score}`, 10, 22);
    g.textAlign = 'right'; g.fillText(`WAVE ${wave}  ${'♥'.repeat(Math.max(0, lives))}`, W - 10, 22);
    if (mode === 'paused') { text('PAUSED', H / 2, 34); text('Tap to resume', H / 2 + 34, 15); }
    if (mode === 'over') { text('GAME OVER', H / 2 - 20, 34, '#ff5a5a'); text(`Score ${score}`, H / 2 + 20, 20); text('Tap or Space to continue', H / 2 + 56, 14); }
  };
  let overAt = 0;
  function loop(t) {
    raf = 0;
    if (!alive) return;
    const dt = Math.min(.05, (t - last) / 1000 || 0);
    last = t;
    const before = mode;
    update(dt);
    if (mode === 'over' && before !== 'over') overAt = t;
    draw();
    raf = requestAnimationFrame(loop);
  }
  const advance = () => {
    if (mode === 'title') start();
    else if (mode === 'paused') { mode = 'play'; ctx.keepAwake(true); }
    else if (mode === 'over' && performance.now() - overAt > 700) mode = 'title';
  };
  let grab = null;
  const toGame = e => {
    const r = canvas.getBoundingClientRect(), k = Math.min(r.width / W, r.height / H);
    return { x: (e.clientX - r.left - (r.width - W * k) / 2) / k, y: (e.clientY - r.top - (r.height - H * k) / 2) / k };
  };
  canvas.addEventListener('pointerdown', e => {
    if (mode !== 'play') return advance();
    canvas.setPointerCapture(e.pointerId);
    const p = toGame(e);
    grab = { dx: player.x - p.x, dy: player.y - p.y };
  });
  canvas.addEventListener('pointermove', e => { if (grab && mode === 'play') { const p = toGame(e); player.x = p.x + grab.dx; player.y = p.y + grab.dy; } });
  canvas.addEventListener('pointerup', () => { grab = null; });
  ctx.listen(window, 'keydown', e => {
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    if (e.code === 'Space' && !e.repeat) advance();
    if (e.code === 'KeyP' && mode === 'play') mode = 'paused';
    keys.add(e.code);
  });
  ctx.listen(window, 'keyup', e => keys.delete(e.code));

  mode = 'title';
  raf = requestAnimationFrame(loop);
  const pause = () => { if (mode === 'play') mode = 'paused'; ctx.keepAwake(false); keys.clear(); draw(); alive = false; cancelAnimationFrame(raf); raf = 0; };
  return {
    pause,
    resume() { if (alive) return; alive = true; last = 0; raf = requestAnimationFrame(loop); },
    destroy: pause,
    back() { if (mode === 'play') { mode = 'paused'; return true; } if (mode !== 'title') { mode = 'title'; return true; } return false; }
  };
});
