/* 形の計算と、表示用の文字づくり。長さはすべてメートルで持つ */

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const dist = (a, b) => len(sub(a, b));
export const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

/* base を通る鉛直線の上で、カメラの視線にいちばん近い点（高さを測るときに使う） */
export function closestOnVertical(base, rayO, rayD) {
  const u = [0, 1, 0];
  const w0 = sub(base, rayO);
  const b = dot(u, rayD), c = dot(rayD, rayD), d = dot(u, w0), e = dot(rayD, w0);
  const den = c - b * b;
  if (den < 1e-6) return null;            // 真上・真下を向いているときは決まらない
  const t = (b * e - c * d) / den;
  return [base[0], base[1] + t, base[2]];
}

/* 平面上の多角形の面積（3Dのまま計算する） */
export function polygonArea(pts) {
  if (pts.length < 3) return 0;
  let n = [0, 0, 0];
  for (let i = 0; i < pts.length; i++) n = add(n, cross(pts[i], pts[(i + 1) % pts.length]));
  return len(n) / 2;
}

export function perimeter(pts, closed) {
  let s = 0;
  for (let i = 0; i < pts.length - 1; i++) s += dist(pts[i], pts[i + 1]);
  if (closed && pts.length > 2) s += dist(pts[pts.length - 1], pts[0]);
  return s;
}

/* b を頂点とする角度（度） */
export function angleAt(a, b, c) {
  const v1 = norm(sub(a, b)), v2 = norm(sub(c, b));
  return Math.acos(Math.max(-1, Math.min(1, dot(v1, v2)))) * 180 / Math.PI;
}

/* 3点から床の上の長方形をつくる：p0→p1 が1辺、p2 までの距離がもう1辺 */
export function rectFrom3(p0, p1, p2) {
  const e = sub(p1, p0);
  const n = norm(cross([0, 1, 0], [e[0], 0, e[2]]));
  const depth = dot(sub(p2, p0), n);
  const off = mul(n, depth);
  return [p0, p1, add(p1, off), add(p0, off)];
}

export const boxTop = (base, h) => base.map(p => [p[0], p[1] + h, p[2]]);

/* ---- 表示 ---- */
export const UNITS = ['cm', 'mm', 'm', '尺'];
const SHAKU = 10 / 33;                     // 1尺 = 10/33 m ≒ 30.3cm
const JO = 1.62;                           // 不動産の表示で使う 1畳 = 1.62㎡
const TSUBO = 400 / 121;                   // 1坪 ≒ 3.306㎡

const num = (v, d) => v.toLocaleString('ja-JP', { minimumFractionDigits: d, maximumFractionDigits: d });

export function fmtLen(m, unit = 'cm') {
  switch (unit) {
    case 'mm': return `${num(Math.round(m * 1000), 0)} mm`;
    case 'm': return `${num(m, 2)} m`;
    case '尺': return `${num(m / SHAKU, 2)} 尺`;
    default: return `${num(m * 100, 1)} cm`;
  }
}

/* 面積：小さいものは cm²、部屋ぐらいなら ㎡ に畳・坪を添える */
export function fmtArea(m2) {
  if (m2 < 0.5) return { main: `${num(m2 * 10000, 0)} cm²`, sub: '' };
  return { main: `${num(m2, 2)} m²`, sub: `約 ${num(m2 / JO, 1)} 畳・${num(m2 / TSUBO, 2)} 坪` };
}

export function fmtVol(m3) {
  const l = m3 * 1000;
  if (l < 1000) return { main: `${num(l, 1)} L`, sub: `${num(m3, 3)} m³` };
  return { main: `${num(m3, 2)} m³`, sub: `${num(l, 0)} L` };
}

export const fmtDeg = d => `${num(d, 1)}°`;
