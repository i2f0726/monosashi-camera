import * as G from './geom.js';

const $ = s => document.querySelector(s);
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const keep = (k, v) => localStorage.setItem(k, JSON.stringify(v));

const MODES = {
  dist:   { name: '距離', guide: ['はかりはじめの位置に丸を合わせて、タップ', 'おわりの位置でタップ'] },
  height: { name: '高さ', guide: ['ものの下（床）に丸を合わせて、タップ', 'スマホを上へ向けて、てっぺんでタップ'] },
  area:   { name: '広さ', guide: ['角に丸を合わせて、タップ', '次の角でタップ', '次の角でタップ。最初の点に戻ると完成'] },
  box:    { name: '箱',   guide: ['底の角でタップ', '底の となりの角でタップ', '奥行きの位置でタップ', 'スマホを上へ向けて、箱のてっぺんでタップ'] },
  angle:  { name: '角度', guide: ['1つめの点でタップ', '角の頂点でタップ', 'もう1つの点でタップ'] },
};
const NEED_HIT = { dist: [0, 1], height: [0], area: 'all', box: [0, 1, 2], angle: [0, 1, 2] };

let settings = load('mc-settings', { unit: 'cm' });
let records = load('mc-records', []);

/* ---- 測っている途中の状態 ---- */
let mode = 'dist';
let pts = [];              // 置いた点
let shapes = [];           // できあがった図形 { mode, pts, closed }
let lastShape = null;      // 結果カードに出している図形
let saved = false;
let cursor = null, snapFirst = false, hasHit = false, hitNormal = [0, 1, 0];
let everFound = false;     // この回で床や机が一度でも見つかったか

/* ---- WebXR ---- */
let session = null, refSpace = null, hitSource = null, gl = null;
let M = null, camPos = [0, 0, 0], camDir = [0, 0, -1];
const cv = $('#overlay'), ctx = cv.getContext('2d');
let W = 0, H = 0, dpr = 1;

/* ====================== ホーム ====================== */
function renderUnits() {
  const box = $('#units');
  box.innerHTML = '';
  for (const u of G.UNITS) {
    const b = document.createElement('button');
    b.textContent = u;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(settings.unit === u));
    b.onclick = () => { settings.unit = u; keep('mc-settings', settings); renderUnits(); };
    box.append(b);
  }
  $('#unit').textContent = settings.unit;
}

function fmtDate(t) {
  const d = new Date(t);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function recText(r) {
  return [r.memo, `${r.title}：${r.main}`, r.sub, r.detail].filter(Boolean).join('\n');
}

function renderRecords() {
  const ul = $('#records');
  ul.innerHTML = '';
  $('#rec-empty').hidden = records.length > 0;
  $('#rec-count').textContent = records.length ? `${records.length}件` : '';
  for (const r of [...records].reverse()) {
    const li = document.createElement('li');
    li.className = 'rec';
    li.innerHTML = `
      <div class="rec-head"><span>${r.title}</span><span>${fmtDate(r.date)}</span></div>
      <div class="rec-main"></div><div class="rec-sub"></div><div class="rec-detail"></div>
      <input class="rec-memo" placeholder="メモ（例：リビングの窓、冷蔵庫の置き場）" maxlength="60">
      <div class="rec-btns"><button class="share">送る・コピー</button><button class="del">削除</button></div>`;
    li.querySelector('.rec-main').textContent = r.main;
    li.querySelector('.rec-sub').textContent = r.sub || '';
    li.querySelector('.rec-detail').textContent = r.detail || '';
    const memo = li.querySelector('.rec-memo');
    memo.value = r.memo || '';
    memo.onchange = () => { r.memo = memo.value.trim(); keep('mc-records', records); };
    li.querySelector('.share').onclick = async () => {
      const text = recText(r);
      try {
        if (navigator.share) await navigator.share({ text });
        else { await navigator.clipboard.writeText(text); alert('コピーしました'); }
      } catch { /* 閉じただけ */ }
    };
    li.querySelector('.del').onclick = () => {
      if (!confirm('この記録を削除しますか？')) return;
      records = records.filter(x => x.id !== r.id);
      keep('mc-records', records);
      renderRecords();
    };
    ul.append(li);
  }
}

async function checkSupport() {
  const msg = $('#support'), btn = $('#start');
  if (!window.isSecureContext) { msg.textContent = 'https のページで開いてください。'; msg.classList.add('ng'); return; }
  let ok = false;
  try { ok = !!navigator.xr && await navigator.xr.isSessionSupported('immersive-ar'); } catch { ok = false; }
  if (ok) { btn.disabled = false; msg.textContent = 'カメラを使います。はじめての時は許可を求められます。'; }
  else {
    msg.innerHTML = 'この端末・ブラウザでは AR が使えません。<br>Android の Chrome で、「Google Play 開発者サービス（AR）」が入っている機種で開いてください。';
    msg.classList.add('ng');
  }
}

/* ====================== AR を始める・終える ====================== */
async function startAR() {
  const root = $('#ar');
  root.hidden = false;
  document.body.classList.add('in-ar');
  try {
    session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['hit-test', 'local'],
      optionalFeatures: ['dom-overlay'],
      domOverlay: { root },
    });
  } catch (e) {
    root.hidden = true;
    document.body.classList.remove('in-ar');
    alert('AR を始められませんでした。カメラの許可を確かめてください。\n' + (e.message || e));
    return;
  }
  session.addEventListener('end', onEnd);
  try {
    const glCanvas = document.createElement('canvas');
    gl = glCanvas.getContext('webgl', { xrCompatible: true, alpha: true });
    await gl.makeXRCompatible?.();
    session.updateRenderState({ baseLayer: new XRWebGLLayer(session, gl) });
    refSpace = await session.requestReferenceSpace('local');
    const viewer = await session.requestReferenceSpace('viewer');
    hitSource = await session.requestHitTestSource({ space: viewer });
  } catch (e) {
    alert('AR の準備に失敗しました。\n' + (e.message || e));
    session.end();
    return;
  }
  session.addEventListener('select', place);
  if (!session.domOverlayState) toast('この端末は画面の重ね表示に対応していません');
  pts = []; shapes = []; lastShape = null; everFound = false;
  showResult(null);
  setMode(mode);
  session.requestAnimationFrame(onFrame);
}

function onEnd() {
  hitSource?.cancel?.();
  session = hitSource = refSpace = null;
  $('#ar').hidden = true;
  document.body.classList.remove('in-ar');
  renderRecords();
}

/* ====================== 毎フレーム ====================== */
function onFrame(t, frame) {
  if (!session) return;
  session.requestAnimationFrame(onFrame);
  const layer = session.renderState.baseLayer;
  gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

  const pose = frame.getViewerPose(refSpace);
  if (!pose) { hasHit = false; draw(); return; }
  const view = pose.views[0];
  M = mat4mul(view.projectionMatrix, view.transform.inverse.matrix);
  const m = view.transform.matrix;
  camPos = [m[12], m[13], m[14]];
  camDir = G.norm([-m[8], -m[9], -m[10]]);

  const hits = frame.getHitTestResults(hitSource);
  let hit = null;
  if (hits.length) {
    const hp = hits[0].getPose(refSpace);
    if (hp) {
      const hm = hp.transform.matrix;
      hit = [hm[12], hm[13], hm[14]];
      hitNormal = G.norm([hm[4], hm[5], hm[6]]);
    }
  }
  hasHit = !!hit;
  if (hit && !everFound) { everFound = true; toast('床や机が見つかりました。白い丸を合わせてタップ'); navigator.vibrate?.(15); }
  cursor = computeCursor(hit);
  draw();
  updateGuide();
}

function verticalPhase() {
  return (mode === 'height' && pts.length === 1) || (mode === 'box' && pts.length === 3);
}

function computeCursor(hit) {
  snapFirst = false;
  if (mode === 'height' && pts.length === 1) return G.closestOnVertical(pts[0], camPos, camDir);
  if (mode === 'box' && pts.length === 3) {
    // 視線にいちばん近い底の角の上で高さをとる
    const base = G.rectFrom3(...pts);
    let best = null, bd = Infinity;
    for (const c of base) {
      const q = G.closestOnVertical(c, camPos, camDir);
      if (!q) continue;
      const v = G.sub(q, camPos), along = G.dot(v, camDir);
      const d = G.len(G.sub(v, G.mul(camDir, along)));
      if (along > 0 && d < bd) { bd = d; best = q; }
    }
    return best;
  }
  if (!hit) return null;
  if (mode === 'area' && pts.length >= 3) {
    const a = project(pts[0]), b = project(hit);
    if ((a && b && Math.hypot(a.x - b.x, a.y - b.y) < 36 * dpr) || G.dist(pts[0], hit) < 0.05) { snapFirst = true; return pts[0]; }
  }
  return hit;
}

/* ====================== 点を置く ====================== */
function place() {
  if (!session) return;
  if (!cursor) { toast(verticalPhase() ? 'スマホを少し上下に動かしてください' : 'まだ床や机が見つかっていません'); return; }
  navigator.vibrate?.(15);
  if (pts.length === 0) showResult(null);
  const c = cursor.slice();
  switch (mode) {
    case 'dist': case 'height':
      pts.push(c); if (pts.length === 2) finish(); break;
    case 'angle':
      pts.push(c); if (pts.length === 3) finish(); break;
    case 'area':
      if (snapFirst) finish(true); else pts.push(c); break;
    case 'box':
      pts.push(c); if (pts.length === 4) finish(); break;
  }
  updateButtons();
}

function finish(closed = false) {
  const shape = { mode, pts: pts.slice(), closed };
  shapes.push(shape);
  if (shapes.length > 12) shapes.shift();
  pts = [];
  showResult(shape);
  navigator.vibrate?.([20, 40, 20]);
}

function undo() {
  if (pts.length) pts.pop();
  else if (shapes.length) { shapes.pop(); showResult(null); }
  updateButtons();
}

function clearAll() {
  pts = []; shapes = []; showResult(null); updateButtons();
}

function setMode(m) {
  mode = m; pts = [];
  for (const b of $('#modes').children) b.setAttribute('aria-selected', String(b.dataset.mode === m));
  updateButtons();
  updateGuide();
}

function updateButtons() {
  $('#close').hidden = !(mode === 'area' && pts.length >= 3);
  $('#undo').disabled = !pts.length && !shapes.length;
  $('#clear').disabled = !pts.length && !shapes.length;
}

function updateGuide() {
  let text;
  if (lastShape && !pts.length) text = '';
  else {
    const g = MODES[mode].guide;
    text = g[Math.min(pts.length, g.length - 1)];
    if (!verticalPhase() && !hasHit) text = '床や机を探しています。スマホをゆっくり左右に動かしてください';
  }
  const el = $('#guide');
  if (el.textContent !== text) el.textContent = text;
}

/* ====================== 図形 → 線・面・ラベル ====================== */
function build(m, P, closed) {
  const u = settings.unit, L = x => G.fmtLen(x, u);
  const s = { segs: [], fills: [], labels: [], result: null };
  const seg = (a, b, label = true) => {
    s.segs.push([a, b]);
    if (label) s.labels.push({ p: G.mid(a, b), t: L(G.dist(a, b)) });
  };
  switch (m) {
    case 'dist': case 'height':
      if (P.length >= 2) {
        seg(P[0], P[1]);
        s.result = { title: MODES[m].name, main: L(G.dist(P[0], P[1])) };
      }
      break;
    case 'angle':
      for (let i = 0; i < P.length - 1; i++) seg(P[i], P[i + 1], false);
      if (P.length === 3) {
        const d = G.fmtDeg(G.angleAt(P[0], P[1], P[2]));
        s.labels.push({ p: P[1], t: d, big: true });
        s.result = { title: '角度', main: d };
      }
      break;
    case 'area': {
      for (let i = 0; i < P.length - 1; i++) seg(P[i], P[i + 1]);
      if (P.length >= 3) {
        if (closed) seg(P[P.length - 1], P[0]); else s.segs.push([P[P.length - 1], P[0], 'dash']);
        s.fills.push(P);
        const a = G.fmtArea(G.polygonArea(P));
        const c = P.reduce((acc, p) => G.add(acc, G.mul(p, 1 / P.length)), [0, 0, 0]);
        s.labels.push({ p: c, t: a.main, big: true });
        s.result = { title: '広さ', main: a.main, sub: a.sub, detail: `まわりの長さ ${L(G.perimeter(P, true))}` };
      }
      break;
    }
    case 'box': {
      if (P.length <= 2) { for (let i = 0; i < P.length - 1; i++) seg(P[i], P[i + 1]); break; }
      const base = G.rectFrom3(P[0], P[1], P[2]);
      const w = G.dist(base[0], base[1]), dpt = G.dist(base[1], base[2]);
      seg(base[0], base[1]); seg(base[1], base[2]);
      seg(base[2], base[3], false); seg(base[3], base[0], false);
      if (P.length === 3) { s.fills.push(base); break; }
      const h = P[3][1] - base[0][1];
      const top = G.boxTop(base, h);
      for (let i = 0; i < 4; i++) {
        seg(base[i], top[i], i === 0);
        seg(top[i], top[(i + 1) % 4], false);
      }
      s.fills.push(top);
      const v = G.fmtVol(w * dpt * Math.abs(h));
      s.labels.push({ p: top.reduce((a, p) => G.add(a, G.mul(p, .25)), [0, 0, 0]), t: v.main, big: true });
      s.result = { title: '箱（体積）', main: v.main, sub: v.sub, detail: `幅 ${L(w)} × 奥行 ${L(dpt)} × 高さ ${L(Math.abs(h))}` };
      break;
    }
  }
  return s;
}

/* ====================== 結果カード ====================== */
function showResult(shape) {
  lastShape = shape;
  saved = false;
  const box = $('#result');
  if (!shape) { box.hidden = true; return; }
  const r = build(shape.mode, shape.pts, shape.closed).result;
  if (!r) { box.hidden = true; return; }
  $('#r-title').textContent = r.title;
  $('#r-main').textContent = r.main;
  $('#r-sub').textContent = r.sub || '';
  $('#r-detail').textContent = r.detail || '';
  $('#save').textContent = '保存';
  $('#save').disabled = false;
  box.hidden = false;
}

function saveResult() {
  if (!lastShape || saved) return;
  const r = build(lastShape.mode, lastShape.pts, lastShape.closed).result;
  records.push({ id: Date.now().toString(36), date: Date.now(), mode: lastShape.mode, ...r, memo: '' });
  keep('mc-records', records);
  saved = true;
  $('#save').textContent = '保存しました';
  $('#save').disabled = true;
  toast('記録に保存しました（メモはホーム画面で）');
}

/* ====================== 描く ====================== */
function mat4mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}

function clip(p) {
  const [x, y, z] = p;
  return [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13],
          M[2] * x + M[6] * y + M[10] * z + M[14], M[3] * x + M[7] * y + M[11] * z + M[15]];
}
const toScreen = c => ({ x: (c[0] / c[3] + 1) / 2 * W, y: (1 - c[1] / c[3]) / 2 * H });
const NEAR = 0.02;

function project(p) {
  if (!M) return null;
  const c = clip(p);
  return c[3] > NEAR ? toScreen(c) : null;
}

/* 片方がカメラの後ろにある線は、手前で切ってから描く */
function projectSeg(a, b) {
  let ca = clip(a), cb = clip(b);
  if (ca[3] <= NEAR && cb[3] <= NEAR) return null;
  if (ca[3] <= NEAR || cb[3] <= NEAR) {
    const t = (NEAR - ca[3]) / (cb[3] - ca[3]);
    const cut = ca.map((v, i) => v + (cb[i] - v) * t);
    if (ca[3] <= NEAR) ca = cut; else cb = cut;
  }
  return [toScreen(ca), toScreen(cb)];
}

function resize() {
  dpr = window.devicePixelRatio || 1;
  const w = cv.clientWidth * dpr, h = cv.clientHeight * dpr;
  if (w !== W || h !== H) { W = cv.width = w; H = cv.height = h; }
}

function drawShape(s, live) {
  for (const poly of s.fills) {
    const sp = poly.map(project);
    if (sp.some(p => !p)) continue;
    ctx.beginPath();
    sp.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
    ctx.closePath();
    ctx.fillStyle = live ? 'rgba(255,122,69,.18)' : 'rgba(246,243,236,.22)';
    ctx.fill();
  }
  for (const [a, b, kind] of s.segs) {
    const sg = projectSeg(a, b);
    if (!sg) continue;
    ctx.setLineDash(kind === 'dash' ? [8 * dpr, 8 * dpr] : []);
    ctx.beginPath(); ctx.moveTo(sg[0].x, sg[0].y); ctx.lineTo(sg[1].x, sg[1].y);
    ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = 6 * dpr; ctx.stroke();
    ctx.strokeStyle = live ? '#FF7A45' : '#FFFFFF'; ctx.lineWidth = 3 * dpr; ctx.stroke();
  }
  ctx.setLineDash([]);
}

function dot(p, r, fill, stroke) {
  const q = project(p);
  if (!q) return;
  ctx.beginPath(); ctx.arc(q.x, q.y, r * dpr, 0, Math.PI * 2);
  ctx.fillStyle = fill; ctx.fill();
  ctx.lineWidth = 2 * dpr; ctx.strokeStyle = stroke; ctx.stroke();
}

function label(l) {
  const q = project(l.p);
  if (!q) return;
  const fs = (l.big ? 18 : 14) * dpr;
  ctx.font = `700 ${fs}px system-ui, "Hiragino Sans", "Noto Sans JP", sans-serif`;
  const tw = ctx.measureText(l.t).width, ph = fs * 1.6, pw = tw + fs * 1.2;
  const x = q.x - pw / 2, y = q.y - ph / 2;
  ctx.beginPath(); ctx.roundRect(x, y, pw, ph, ph / 2);
  ctx.fillStyle = l.big ? 'rgba(31,43,68,.92)' : 'rgba(246,243,236,.95)'; ctx.fill();
  ctx.fillStyle = l.big ? '#F6F3EC' : '#1F2B44';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(l.t, q.x, q.y + 1);
}

function drawReticle(p, n, snap) {
  const t1 = G.norm(Math.abs(n[1]) < .9 ? G.cross(n, [0, 1, 0]) : G.cross(n, [1, 0, 0]));
  const t2 = G.cross(n, t1);
  const r = snap ? 0.06 : 0.04;
  const ring = [];
  for (let i = 0; i <= 32; i++) {
    const a = i / 32 * Math.PI * 2;
    ring.push(project(G.add(p, G.add(G.mul(t1, Math.cos(a) * r), G.mul(t2, Math.sin(a) * r)))));
  }
  if (ring.some(q => !q)) return;
  ctx.beginPath();
  ring.forEach((q, i) => i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y));
  ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = 5 * dpr; ctx.stroke();
  ctx.strokeStyle = snap ? '#FF7A45' : '#FFFFFF'; ctx.lineWidth = 2.5 * dpr; ctx.stroke();
}

function draw() {
  resize();
  ctx.clearRect(0, 0, W, H);
  if (!M) return;
  const labels = [];
  for (const sh of shapes) {
    const s = build(sh.mode, sh.pts, sh.closed);
    drawShape(s, false);
    sh.pts.forEach(p => dot(p, 4, '#fff', '#1F2B44'));
    labels.push(...s.labels);
  }
  if (pts.length) {
    const P = cursor ? [...pts, cursor] : pts;
    const s = build(mode, P, false);
    drawShape(s, true);
    pts.forEach(p => dot(p, 6, '#fff', '#FF7A45'));
    labels.push(...s.labels);
  }
  labels.forEach(label);

  // ねらいの丸
  if (cursor) {
    if (verticalPhase()) dot(cursor, 7, 'rgba(255,122,69,.9)', '#fff');
    else drawReticle(cursor, snapFirst ? [0, 1, 0] : hitNormal, snapFirst);
  }
  // 画面のまん中の小さな十字（床や机が見つからない時の目印）
  if (!cursor) {
    const cx = W / 2, cy = H / 2, k = 10 * dpr;
    ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 2 * dpr;
    ctx.beginPath(); ctx.moveTo(cx - k, cy); ctx.lineTo(cx + k, cy); ctx.moveTo(cx, cy - k); ctx.lineTo(cx, cy + k); ctx.stroke();
  }
}

/* ====================== 小物 ====================== */
let toastTimer = 0;
function toast(t) {
  const el = $('#toast');
  el.textContent = t; el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 1800);
}

function setupAR() {
  const modes = $('#modes');
  for (const [k, v] of Object.entries(MODES)) {
    const b = document.createElement('button');
    b.textContent = v.name; b.dataset.mode = k; b.setAttribute('role', 'tab');
    b.onclick = () => { setMode(k); showResult(null); };
    modes.append(b);
  }
  // ボタンを押したときに、画面タップ（点を置く）として数えない
  document.querySelectorAll('#ar .ui').forEach(el => el.addEventListener('beforexrselect', e => e.preventDefault()));
  $('#place').onclick = place;
  $('#undo').onclick = undo;
  $('#clear').onclick = clearAll;
  $('#close').onclick = () => { if (pts.length >= 3) { finish(true); updateButtons(); } };
  $('#save').onclick = saveResult;
  $('#again').onclick = () => showResult(null);
  $('#exit').onclick = () => session?.end();
  $('#unit').onclick = () => {
    settings.unit = G.UNITS[(G.UNITS.indexOf(settings.unit) + 1) % G.UNITS.length];
    keep('mc-settings', settings);
    renderUnits();
    if (lastShape) { const s = saved; showResult(lastShape); if (s) { saved = true; $('#save').textContent = '保存しました'; $('#save').disabled = true; } }
  };
}

$('#start').onclick = startAR;
setupAR();
renderUnits();
renderRecords();
checkSupport();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
