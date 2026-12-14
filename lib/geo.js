'use strict';
/* 地理運算與 GeoJSON 小工具（座標一律 [經度, 緯度]，WGS84） */

const R = 6371008.8; // 地球平均半徑（公尺）
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
const r6 = (n) => Math.round(n * 1e6) / 1e6;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** 兩點距離（公尺） */
function haversine(a, b) {
  const dLat = rad(b[1] - a[1]), dLng = rad(b[0] - a[0]);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/** 方位角（度，0=正北） */
function bearing(a, b) {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) -
            Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/** 從某點出發，朝方位角走一段距離後的座標 */
function destination(p, dist, brg) {
  const d = dist / R, t = rad(brg), lat1 = rad(p[1]), lng1 = rad(p[0]);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(t));
  const lng2 = lng1 + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(lat1),
                                 Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return [r6(deg(lng2)), r6(deg(lat2))];
}

/** 以中心點與半徑（公尺）產生多邊形座標；steps=6 就是六邊形 */
function circle(center, radiusM, steps = 48, rotate = 0) {
  const ring = [];
  for (let i = 0; i < steps; i++) ring.push(destination(center, radiusM, rotate + (i * 360) / steps));
  ring.push(ring[0]);
  return [ring];
}

function inBbox(pt, b) { return pt[0] >= b[0] && pt[0] <= b[2] && pt[1] >= b[1] && pt[1] <= b[3]; }

function pointInRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** rings[0] 為外環，其餘為洞 */
function pointInPolygon(pt, rings) {
  if (!pointInRing(pt, rings[0])) return false;
  return !rings.slice(1).some((h) => pointInRing(pt, h));
}

function lineLength(coords) {
  let n = 0;
  for (let i = 1; i < coords.length; i++) n += haversine(coords[i - 1], coords[i]);
  return n;
}

/** 沿折線走 dist 公尺，回傳座標與當下方位角 */
function pointAlong(coords, dist) {
  let left = Math.max(0, dist);
  for (let i = 1; i < coords.length; i++) {
    const seg = haversine(coords[i - 1], coords[i]);
    if (left <= seg || i === coords.length - 1) {
      const t = seg === 0 ? 0 : Math.min(1, left / seg);
      return {
        point: [r6(coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * t),
                r6(coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * t)],
        bearing: bearing(coords[i - 1], coords[i])
      };
    }
    left -= seg;
  }
  return { point: coords[0], bearing: 0 };
}

/** 可重現的亂數（同一個 seed 永遠產生同一串數字） */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function parseBbox(s) {
  if (!s) return null;
  const p = String(s).split(',').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isFinite(n))) throw new HttpError(400, 'bbox 格式應為：西,南,東,北');
  return p;
}

function feature(geometry, properties, id) {
  const f = { type: 'Feature', properties: properties || {}, geometry };
  if (id !== undefined) f.id = id;
  return f;
}

function featureCollection(features, meta) {
  return { type: 'FeatureCollection', features, _meta: Object.assign({ count: features.length }, meta) };
}

/* ---------- 幾何簡化（Douglas-Peucker）：官方界線很細，傳給前端前先簡化 ---------- */
function _dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
function _perp(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  if (dx === 0 && dy === 0) return _dist(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return _dist(p, [a[0] + t * dx, a[1] + t * dy]);
}
function _dp(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let maxD = 0, idx = -1;
    for (let i = s + 1; i < e; i++) {
      const d = _perp(pts[i], pts[s], pts[e]);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (idx > 0 && maxD > tol) { keep[idx] = 1; stack.push([s, idx], [idx, e]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function simplifyRing(ring, tol) {
  if (!(tol > 0) || ring.length <= 10) return ring;
  let m = 1, md = 0;                                   // 封閉環先在離起點最遠處切成兩段，再各自簡化
  for (let i = 1; i < ring.length - 1; i++) { const d = _dist(ring[i], ring[0]); if (d > md) { md = d; m = i; } }
  const out = _dp(ring.slice(0, m + 1), tol).concat(_dp(ring.slice(m), tol).slice(1));
  return out.length >= 4 ? out : ring;
}
/** tol 單位為「度」（0.0002 度約 20 公尺）。只處理 Polygon / MultiPolygon */
function simplifyGeometry(g, tol) {
  if (!g) return g;
  if (g.type === 'Polygon') return { type: 'Polygon', coordinates: g.coordinates.map((r) => simplifyRing(r, tol)) };
  if (g.type === 'MultiPolygon') return { type: 'MultiPolygon', coordinates: g.coordinates.map((p) => p.map((r) => simplifyRing(r, tol))) };
  return g;
}

/* ---------- 面積與外框 ---------- */
function _ringAreaM2(ring) {                       // 球面多邊形面積（Chamberlain–Duquette）
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    sum += rad(ring[i + 1][0] - ring[i][0]) * (2 + Math.sin(rad(ring[i][1])) + Math.sin(rad(ring[i + 1][1])));
  }
  return Math.abs((sum * R * R) / 2);
}
function _polygonAreaM2(rings) {
  return _ringAreaM2(rings[0]) - rings.slice(1).reduce((a, h) => a + _ringAreaM2(h), 0);
}
/** Polygon / MultiPolygon 的面積（平方公里，扣除內洞） */
function areaKm2(g) {
  if (!g) return 0;
  if (g.type === 'Polygon') return _polygonAreaM2(g.coordinates) / 1e6;
  if (g.type === 'MultiPolygon') return g.coordinates.reduce((a, p) => a + _polygonAreaM2(p), 0) / 1e6;
  return 0;
}

/** 幾何外框 [西, 南, 東, 北] */
function bboxOf(g) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  (function walk(c) {
    if (typeof c[0] === 'number') { if (c[0] < w) w = c[0]; if (c[0] > e) e = c[0]; if (c[1] < s) s = c[1]; if (c[1] > n) n = c[1]; }
    else for (const x of c) walk(x);
  })(g.coordinates);
  return [w, s, e, n];
}
const bboxIntersects = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

function pointInGeometry(pt, g) {
  if (g.type === 'Polygon') return pointInPolygon(pt, g.coordinates);
  if (g.type === 'MultiPolygon') return g.coordinates.some((p) => pointInPolygon(pt, p));
  return false;
}

module.exports = {
  R, HttpError, haversine, bearing, destination, circle, inBbox, pointInPolygon,
  lineLength, pointAlong, mulberry32, parseBbox, feature, featureCollection, r6, simplifyGeometry, areaKm2, bboxOf, bboxIntersects, pointInGeometry
};
