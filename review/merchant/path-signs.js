// Merchant Citadel path network v2, final hardening: readable fingerpost boards (owner: "text, icons or both, a shared texture atlas, one material, readable from the chase camera,
// district colours as a secondary aid"). Everything is drawn at load time on one canvas (no download): one cell per destination, 704 x 154 px each,
//   [ pad | round icon badge | destination name | pad ]   a plank with a dark border and iron nails; the pointed end of the board sits in the pad.
// All boards of all posts are merged into ONE mesh with ONE material: the atlas as the colour map, the district colour as vertex colour (it tints the plank,
// the ink stays dark), so the whole signage costs one draw call and one texture. The back of every board is mapped mirrored, so the name reads left to right from either side.
// Destination names come from the existing metadata (paths-v2.json -> posts[].boards[].label); SIGNS maps a metadata label to the name painted on the board and its icon.
export const SIGNS = {
  'Town': ['Merchant Citadel', 'gate'], 'Sky Quay': ['Sky Quay', 'anchor'], 'Quay (rim)': ['Sky Quay', 'anchor'],
  'Caravans': ['Caravan Green', 'wagon'], 'Camp': ['Caravan Camp', 'tent'], 'Meadow way': ['Caravan Green', 'wagon'],
  'Rim Walk to the tea': ['Tea Terraces', 'leaf'], 'Tea terraces': ['Tea Terraces', 'leaf'], 'Promenade': ['Tea Promenade', 'leaf'],
  "Porters' Way": ["Porters' Way", 'crate'], 'Lookout': ['Lookout', 'eye'], 'Cloudfall': ['Cloudfall', 'falls'], 'Tea Stack bridge': ['Tea Stack', 'bridge'],
  'Hall lawn': ['Hall Lawn', 'tree'], 'Hall': ['Exchange Hall', 'hall'], 'Shoulder path': ['Shoulder Path', 'path'], 'Shoulder Table': ['Shoulder Table', 'table'],
  'Counting Crag': ['Counting Crag', 'mountain'],
};
const CW = 704, CH = 154, PAD = 6, INK = '#24170f', PAPER = '#f3e6c4', PLANK = '#efe4c8';
const LAYOUT = { icon: [0.13, 0.27], text: [0.29, 0.86] };          // u ranges inside a cell (the pointed tip occupies 0 - 0.12 on the back and 0.88 - 1 on the front)

function icon(ctx, name, cx, cy, r) {                                  // 14 small glyphs in a unit square scaled by r, ink on a paper roundel
  ctx.save(); ctx.translate(cx, cy); ctx.fillStyle = PAPER; ctx.strokeStyle = INK; ctx.lineWidth = r * 0.12; ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill(); ctx.stroke();
  ctx.scale(r * 0.62, r * 0.62); ctx.fillStyle = INK; ctx.strokeStyle = INK; ctx.lineWidth = 0.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const poly = (pts) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill(); };
  const door = (x, y, w, h) => { ctx.save(); ctx.fillStyle = PAPER; ctx.beginPath(); ctx.moveTo(x - w / 2, y + h); ctx.lineTo(x - w / 2, y + w / 2); ctx.arc(x, y + w / 2, w / 2, Math.PI, 0); ctx.lineTo(x + w / 2, y + h); ctx.fill(); ctx.restore(); };
  switch (name) {
    case 'gate': poly([[-1, 1], [-1, -0.45], [-0.8, -0.45], [-0.8, -0.7], [-0.55, -0.7], [-0.55, -0.45], [-0.15, -0.45], [-0.15, -0.7], [0.15, -0.7], [0.15, -0.45], [0.55, -0.45], [0.55, -0.7], [0.8, -0.7], [0.8, -0.45], [1, -0.45], [1, 1]]); door(0, 0.1, 0.8, 0.9); break;
    case 'anchor': ctx.beginPath(); ctx.arc(0, -0.75, 0.2, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, -0.55); ctx.lineTo(0, 0.85); ctx.moveTo(-0.45, -0.3); ctx.lineTo(0.45, -0.3); ctx.moveTo(-0.85, 0.2); ctx.quadraticCurveTo(-0.7, 0.95, 0, 0.85); ctx.quadraticCurveTo(0.7, 0.95, 0.85, 0.2); ctx.stroke(); break;
    case 'wagon': poly([[-0.8, 0.0], [0.8, 0.0], [0.8, 0.4], [-0.8, 0.4]]); ctx.beginPath(); ctx.arc(0, 0, 0.7, Math.PI, 0); ctx.fill(); ctx.fillStyle = PAPER; ctx.beginPath(); ctx.arc(-0.45, 0.62, 0.3, 0, 7); ctx.arc(0.45, 0.62, 0.3, 0, 7); ctx.fill(); ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(-0.45, 0.62, 0.22, 0, 7); ctx.arc(0.45, 0.62, 0.22, 0, 7); ctx.fill(); break;
    case 'tent': poly([[-0.95, 0.8], [0, -0.85], [0.95, 0.8]]); ctx.save(); ctx.fillStyle = PAPER; ctx.beginPath(); ctx.moveTo(-0.28, 0.8); ctx.lineTo(0, 0.05); ctx.lineTo(0.28, 0.8); ctx.fill(); ctx.restore(); break;
    case 'leaf': ctx.beginPath(); ctx.moveTo(-0.85, 0.8); ctx.quadraticCurveTo(-1.0, -0.8, 0.85, -0.85); ctx.quadraticCurveTo(1.0, 0.7, -0.85, 0.8); ctx.fill(); ctx.save(); ctx.strokeStyle = PAPER; ctx.lineWidth = 0.12; ctx.beginPath(); ctx.moveTo(-0.7, 0.7); ctx.lineTo(0.5, -0.5); ctx.stroke(); ctx.restore(); break;
    case 'crate': ctx.fillRect(-0.8, -0.8, 1.6, 1.6); ctx.save(); ctx.strokeStyle = PAPER; ctx.lineWidth = 0.14; ctx.strokeRect(-0.6, -0.6, 1.2, 1.2); ctx.beginPath(); ctx.moveTo(-0.6, -0.6); ctx.lineTo(0.6, 0.6); ctx.moveTo(0.6, -0.6); ctx.lineTo(-0.6, 0.6); ctx.stroke(); ctx.restore(); break;
    case 'eye': ctx.beginPath(); ctx.moveTo(-0.95, 0); ctx.quadraticCurveTo(0, -1.0, 0.95, 0); ctx.quadraticCurveTo(0, 1.0, -0.95, 0); ctx.fill(); ctx.fillStyle = PAPER; ctx.beginPath(); ctx.arc(0, 0, 0.38, 0, 7); ctx.fill(); ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(0, 0, 0.2, 0, 7); ctx.fill(); break;
    case 'falls': poly([[-1, -0.9], [-0.2, -0.9], [-0.2, -0.75], [-1, -0.75]]); ctx.fillRect(-1, -0.9, 0.5, 1.9); ctx.fillRect(0.5, -0.9, 0.5, 1.9); ctx.lineWidth = 0.2; for (const x of [-0.2, 0.05, 0.3]) { ctx.beginPath(); ctx.moveTo(x, -0.8); ctx.quadraticCurveTo(x + 0.12, 0, x, 0.8); ctx.stroke(); } break;
    case 'bridge': ctx.lineWidth = 0.22; ctx.beginPath(); ctx.moveTo(-1, 0.15); ctx.quadraticCurveTo(0, -0.95, 1, 0.15); ctx.stroke(); ctx.fillRect(-1, 0.15, 2, 0.2); ctx.fillRect(-0.75, 0.3, 0.2, 0.6); ctx.fillRect(0.55, 0.3, 0.2, 0.6); break;
    case 'tree': ctx.beginPath(); ctx.arc(0, -0.25, 0.7, 0, 7); ctx.fill(); ctx.fillRect(-0.12, 0.2, 0.24, 0.65); ctx.fillRect(-0.7, 0.8, 1.4, 0.15); break;
    case 'hall': poly([[-1, -0.35], [0, -0.95], [1, -0.35]]); for (const x of [-0.7, -0.25, 0.2, 0.65]) ctx.fillRect(x - 0.01, -0.25, 0.2, 0.95); ctx.fillRect(-1, 0.75, 2, 0.2); break;
    case 'mountain': poly([[-1, 0.85], [-0.35, -0.8], [0.2, 0.15], [0.45, -0.3], [1, 0.85]]); ctx.fillStyle = PAPER; poly([[-0.35, -0.8], [-0.62, -0.25], [-0.45, -0.38], [-0.35, -0.2], [-0.2, -0.4], [-0.1, -0.25]]); break;
    case 'path': ctx.lineWidth = 0.24; ctx.beginPath(); ctx.moveTo(-0.7, 0.9); ctx.bezierCurveTo(-0.9, 0.2, 0.9, 0.3, 0.2, -0.35); ctx.bezierCurveTo(-0.2, -0.7, 0.4, -0.8, 0.6, -0.95); ctx.stroke(); break;
    case 'table': poly([[-1, 0.85], [-0.55, -0.55], [0.55, -0.55], [1, 0.85]]); ctx.fillStyle = PAPER; ctx.fillRect(-0.4, -0.35, 0.8, 0.12); break;
    default: ctx.beginPath(); ctx.arc(0, 0, 0.6, 0, 7); ctx.fill();
  }
  ctx.restore();
}

function cell(ctx, y0, text, ic) {
  ctx.save(); ctx.translate(0, y0);
  ctx.fillStyle = PLANK; ctx.fillRect(0, 0, CW, CH);
  ctx.globalAlpha = 0.09; ctx.fillStyle = '#6b4a22'; for (let i = 0; i < 9; i++) { const y = PAD + 8 + i * 15 + ((i * 37) % 7); ctx.fillRect(PAD, y, CW - 2 * PAD, 2 + (i % 3)); } ctx.globalAlpha = 1;
  ctx.strokeStyle = INK; ctx.lineWidth = PAD * 1.6; ctx.strokeRect(PAD * 0.8, PAD * 0.8, CW - PAD * 1.6, CH - PAD * 1.6);                    // dark border (also what a mip sample next to the cell sees)
  ctx.fillStyle = INK; for (const [x, y] of [[0.075, 0.5], [0.925, 0.5]]) { ctx.beginPath(); ctx.arc(CW * x, CH * y, 5, 0, 7); ctx.fill(); }  // iron nails
  const ix = CW * (LAYOUT.icon[0] + LAYOUT.icon[1]) / 2, ir = Math.min(CH * 0.38, CW * (LAYOUT.icon[1] - LAYOUT.icon[0]) / 2); icon(ctx, ic, ix, CH / 2, ir);
  const x0 = CW * LAYOUT.text[0], x1 = CW * LAYOUT.text[1], maxW = x1 - x0; let fs = 76; ctx.textBaseline = 'middle'; ctx.fillStyle = INK; ctx.textAlign = 'left';
  const font = (s) => 'bold ' + s + 'px Georgia, "Palatino Linotype", "Times New Roman", serif'; ctx.font = font(fs); let w = ctx.measureText(text).width;
  let sx = 1; if (w > maxW) { sx = Math.max(0.68, maxW / w); w *= sx; } if (w > maxW) { fs = Math.floor(fs * maxW / w); ctx.font = font(fs); w = ctx.measureText(text).width * sx; }
  ctx.save(); ctx.translate(x0 + (maxW - w) / 2, CH / 2 + 3); ctx.scale(sx, 1); ctx.fillText(text, 0, 0); ctx.restore();
  ctx.restore();
}

export function buildSignAtlas(T, names) {                              // names: [[text, icon], ...] unique; returns { texture, rows: Map key -> [vTop, vBottom] }
  const cv = document.createElement('canvas'); cv.width = CW; cv.height = CH * names.length; const ctx = cv.getContext('2d'); const rows = new Map();
  names.forEach(([text, ic], i) => { cell(ctx, i * CH, text, ic); rows.set(text + '|' + ic, [1 - (i * CH + 3) / cv.height, 1 - ((i + 1) * CH - 3) / cv.height]); });
  const tex = new T.CanvasTexture(cv); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8; tex.generateMipmaps = true; /* the vendored build does not export the filter constants: CanvasTexture defaults (trilinear mipmaps) are what we want */ tex.needsUpdate = true;
  return { texture: tex, rows, width: cv.width, height: cv.height, canvas: cv };
}

// One merged mesh: every board (front + back + edge) of every post. Board geometry as in round 2 (pointed arm, +x along the pointing direction) but longer and taller.
// the district colour is multiplied into a cream plank, so it is pushed toward its own hue (1.6x saturation) to stay a visible secondary cue
const tint = ([r, g, b]) => { const l = (r + g + b) / 3, f = (c) => Math.max(0.12, Math.min(1, l + (c - l) * 1.6)) * 0.94; return [f(r), f(g), f(b)]; };
export function buildSignBoards(T, posts, { heightAt, group, board = { L: 1.4, h: 0.15, t: 0.04, tip: 0.18, step: 0.33, top: 2.28 } }) {
  const labelOf = (b) => SIGNS[b.label] || [b.label, 'path'];
  const uniq = []; const seen = new Set(); for (const p of posts) for (const b of p.boards) { const [t, i] = labelOf(b), k = t + '|' + i; if (!seen.has(k)) { seen.add(k); uniq.push([t, i]); } }
  const atlas = buildSignAtlas(T, uniq), pos = [], uv = [], col = [], idx = [], nrm = []; const { L, h, t, tip } = board; let vcount = 0;
  const centres = [], yc0 = (p, k) => Math.max(p.z, heightAt(p.x, p.n)) - 0.05 + board.top - board.step * k;       // board centres (x, y, z) for the near-camera fade
  const poly = [[0.04, -h], [L - tip, -h], [L, 0], [L - tip, h], [0.04, h]];
  for (const p of posts) {
    const y0 = Math.max(p.z, heightAt(p.x, p.n)) - 0.05;
    p.boards.forEach((b, k) => {
      centres.push(p.x, yc0(p, k), -p.n);
      const [text, ic] = labelOf(b), [vT, vB] = atlas.rows.get(text + '|' + ic), th = Math.PI / 2 - b.yaw, c = Math.cos(th), s = Math.sin(th), yc = y0 + board.top - board.step * k, rgb = tint(b.col);
      const W = (lx, ly, lz) => [p.x + lx * c + lz * s, yc + ly, -p.n - lx * s + lz * c];       // local (+x along the arm, +z the front face normal) -> world (rotation about Y by th)
      const N = (lz) => [lz * s, 0, lz * c];
      const U = (lx, front) => { const f = (lx - poly[0][0]) / (L - poly[0][0]); return front ? f : 1 - f; };
      const V = (ly) => vB + (ly + h) / (2 * h) * (vT - vB);
      for (const front of [true, false]) {                                                 // two faces
        const lz = front ? t / 2 : -t / 2, base = vcount;
        for (const [lx, ly] of poly) { pos.push(...W(lx, ly, lz)); nrm.push(...N(front ? 1 : -1)); uv.push(U(lx, front), V(ly)); col.push(...rgb); vcount++; }
        for (let i = 1; i < poly.length - 1; i++) { if (front) idx.push(base, base + i, base + i + 1); else idx.push(base, base + i + 1, base + i); }
      }
      const edgeV = vT - (vT - vB) * 0.02;                                                  // a dark pixel row of the border
      for (let i = 0; i < poly.length; i++) {                                              // edge strip
        const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length], base = vcount, ex = x2 - x1, ey = y2 - y1, el = Math.hypot(ex, ey) || 1, nx = ey / el, ny = -ex / el;
        for (const [lx, ly, lz] of [[x1, y1, t / 2], [x2, y2, t / 2], [x2, y2, -t / 2], [x1, y1, -t / 2]]) { pos.push(...W(lx, ly, lz)); const nw = [nx * c, ny, -nx * s]; nrm.push(...nw); uv.push(0.5, edgeV); col.push(...rgb); vcount++; }
        idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
      }
    });
  }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeBoundingSphere();
  const mat = new T.MeshStandardMaterial({ map: atlas.texture, vertexColors: true, roughness: 0.82, metalness: 0, side: T.DoubleSide });
  const mesh = new T.Mesh(g, mat); mesh.name = 'PATHS_FINGERPOST_BOARDS'; mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh);
  // the camera can pass right through a board when it swings round a post: while it is within 1.6 m of any board the boards fade (to 15 % at 0.7 m) instead of filling the lens
  let faded = false; const fade = (cam) => { let m = 1e9; for (let i = 0; i < centres.length; i += 3) { const dx = centres[i] - cam.x, dy = centres[i + 1] - cam.y, dz = centres[i + 2] - cam.z, d = dx * dx + dy * dy + dz * dz; if (d < m) m = d; } m = Math.sqrt(m) - 0.7;   // 0.7 m = half the longest board
    const a = Math.max(0.15, Math.min(1, m / 0.9)); if (a < 1) { if (!faded) { mat.transparent = true; mat.depthWrite = false; faded = true; } mat.opacity = a; } else if (faded) { mat.transparent = false; mat.depthWrite = true; mat.opacity = 1; faded = false; } return a; };
  return { fade, mesh, atlas, boards: posts.reduce((a, p) => a + p.boards.length, 0), triangles: idx.length / 3, cells: uniq.length, textureBytes: atlas.width * atlas.height * 4 };
}
