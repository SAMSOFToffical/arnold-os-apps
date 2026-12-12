/* Pixel Studio - pixel art editor */
OS.registerApp(ctx => {
  const { h, iconBtn, toast } = Object.assign({}, OS.ui);
  const PALETTE = ['#000000', '#ffffff', '#7f7f7f', '#e5484d', '#f76b15', '#ffc53d', '#46a758', '#12a594', '#3e63dd', '#8e4ec6', '#d6409f', '#8d5a3b'];
  const saved = ctx.data.get('art', null);
  let size = saved?.size || 16, pixels = saved?.pixels || Array(size * size).fill('');
  let tool = 'Pencil', color = '#e5484d', mirror = false, grid = true, undo = [], redo = [], start = null, before = null, lastCell = null;

  const canvas = h('canvas', { width: 640, height: 640, 'aria-label': 'Drawing canvas', style: 'width:100%;height:100%;object-fit:contain;touch-action:none;cursor:crosshair' });
  const g = canvas.getContext('2d');
  const persist = () => ctx.data.set('art', { size, pixels });
  function draw() {
    const s = 640 / size;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      g.fillStyle = pixels[y * size + x] || ((x + y) % 2 ? '#d8d8dc' : '#f2f2f5');
      g.fillRect(x * s, y * s, s, s);
    }
    if (!grid) return;
    g.strokeStyle = '#0002'; g.lineWidth = 1; g.beginPath();
    for (let i = 0; i <= size; i++) { g.moveTo(i * s, 0); g.lineTo(i * s, 640); g.moveTo(0, i * s); g.lineTo(640, i * s); }
    g.stroke();
  }
  const set = (x, y, c) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    pixels[y * size + x] = c;
    if (mirror) pixels[y * size + size - 1 - x] = c;
  };
  function line(a, b, c) {
    let [x, y] = a;
    const dx = Math.abs(b[0] - x), dy = -Math.abs(b[1] - y), sx = x < b[0] ? 1 : -1, sy = y < b[1] ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      set(x, y, c);
      if (x === b[0] && y === b[1]) return;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x += sx; }
      if (e2 <= dx) { err += dx; y += sy; }
    }
  }
  function fill(x, y, c) {
    const target = pixels[y * size + x];
    if (target === c) return;
    const todo = [[x, y]];
    while (todo.length) {
      const [px, py] = todo.pop();
      if (px < 0 || py < 0 || px >= size || py >= size || pixels[py * size + px] !== target) continue;
      pixels[py * size + px] = c;
      todo.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]);
    }
  }
  const cell = e => {
    const r = canvas.getBoundingClientRect(), side = Math.min(r.width, r.height);
    return [Math.floor((e.clientX - r.left - (r.width - side) / 2) / side * size), Math.floor((e.clientY - r.top - (r.height - side) / 2) / side * size)];
  };
  const inside = ([x, y]) => x >= 0 && y >= 0 && x < size && y < size;
  const remember = snapshot => { undo.push(snapshot); if (undo.length > 60) undo.shift(); redo = []; };
  canvas.addEventListener('pointerdown', e => {
    const p = cell(e);
    if (!inside(p)) return;
    if (tool === 'Pick') {
      const found = pixels[p[1] * size + p[0]];
      if (found) { color = found; tool = 'Pencil'; controls(); }
      return;
    }
    canvas.setPointerCapture(e.pointerId);
    before = pixels.slice(); start = lastCell = p;
    if (tool === 'Fill') { fill(p[0], p[1], color); if (mirror) fill(size - 1 - p[0], p[1], color); }
    else set(p[0], p[1], tool === 'Eraser' ? '' : color);
    draw();
  });
  canvas.addEventListener('pointermove', e => {
    if (!start || tool === 'Fill') return;
    const p = cell(e);
    if (tool === 'Pencil' || tool === 'Eraser') { line(lastCell, p, tool === 'Eraser' ? '' : color); lastCell = p; }
    else {
      pixels = before.slice();
      if (tool === 'Line') line(start, p, color);
      else {
        line(start, [p[0], start[1]], color); line([p[0], start[1]], p, color);
        line(p, [start[0], p[1]], color); line([start[0], p[1]], start, color);
      }
    }
    draw();
  });
  const finish = () => {
    if (!start) return;
    start = null;
    if (before.join() !== pixels.join()) { remember({ size, pixels: before }); persist(); }
  };
  canvas.addEventListener('pointerup', finish);
  canvas.addEventListener('pointercancel', finish);

  function travel(from, to) {
    const snap = from.pop();
    if (!snap) return toast('Nothing to ' + (from === undo ? 'undo' : 'redo'));
    to.push({ size, pixels: pixels.slice() });
    size = snap.size; pixels = snap.pixels.slice();
    persist(); draw(); controls();
  }
  async function exportArt() {
    const scale = Math.floor(512 / size);
    const out = h('canvas', { width: size * scale, height: size * scale }), o = out.getContext('2d');
    pixels.forEach((c, i) => { if (c) { o.fillStyle = c; o.fillRect(i % size * scale, Math.floor(i / size) * scale, scale, scale); } });
    try {
      const path = await ctx.saveFile(`${OS.ROOT}/Pictures/PixelStudio/art_${Date.now()}.png`, out.toDataURL('image/png'), 'image/png');
      toast('Exported to Pictures/PixelStudio');
      return path;
    } catch (e) { toast(e.message); }
  }
  const tools = h('div', { class: 'chips', style: 'padding:6px 12px;justify-content:center' });
  const colors = h('div', { class: 'swatches', style: 'padding:6px 12px;justify-content:center;gap:6px' });
  function controls() {
    const chip = (label, on, fn) => h('button', { class: 'chip' + (on ? ' on' : ''), onclick: fn }, label);
    tools.replaceChildren(
      ...['Pencil', 'Eraser', 'Fill', 'Line', 'Rect', 'Pick'].map(t => chip(t, tool === t, () => { tool = t; controls(); })),
      chip('Mirror', mirror, () => { mirror = !mirror; controls(); }),
      chip('Grid', grid, () => { grid = !grid; draw(); controls(); }),
      ...[16, 32, 64].map(n => chip(n + '²', size === n, () => {
        if (n === size) return;
        remember({ size, pixels: pixels.slice() });
        const next = Array(n * n).fill('');
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) next[y * n + x] = pixels[Math.floor(y * size / n) * size + Math.floor(x * size / n)];
        size = n; pixels = next; persist(); draw(); controls();
      })));
    colors.replaceChildren(
      ...PALETTE.map(c => h('button', { class: 'swatch' + (c === color ? ' on' : ''), style: `background:${c};width:30px;height:30px`, 'aria-label': 'color ' + c, onclick: () => { color = c; if (tool === 'Eraser' || tool === 'Pick') tool = 'Pencil'; controls(); } })),
      h('input', { type: 'color', value: color, 'aria-label': 'Custom color', style: 'width:40px;height:30px;border:0;background:none', onchange: e => { color = e.target.value; controls(); } }));
  }
  ctx.root.append(
    h('div', { class: 'bar' }, h('h1', {}, 'Pixel Studio'),
      iconBtn('back', 'Undo', () => travel(undo, redo)), iconBtn('flip', 'Redo', () => travel(redo, undo)),
      iconBtn('trash', 'Clear canvas', () => { remember({ size, pixels: pixels.slice() }); pixels = Array(size * size).fill(''); persist(); draw(); toast('Cleared. Undo brings it back.'); }),
      iconBtn('down', 'Export PNG to Pictures', exportArt)),
    h('div', { style: 'flex:1;min-height:0;padding:0 10px' }, canvas), tools, colors);
  ctx.listen(window, 'keydown', e => {
    if (!(e.ctrlKey || e.metaKey)) return;
    if (e.key === 'z') { e.preventDefault(); travel(undo, redo); }
    if (e.key === 'y') { e.preventDefault(); travel(redo, undo); }
  });
  controls(); draw();
  return {};
});
