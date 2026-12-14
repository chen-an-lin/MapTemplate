'use strict';
/* GeoJSON → CSV / KML（由後端即時產生，不是靜態檔案） */

function* points(coords) {
  if (!Array.isArray(coords)) return;
  if (typeof coords[0] === 'number') { yield coords; return; }
  for (const c of coords) yield* points(c);
}

/** 幾何外框的中心點（點狀物件就是它自己） */
function centerOf(g) {
  const pts = [];
  if (g && g.type === 'GeometryCollection') (g.geometries || []).forEach((x) => pts.push(...points(x.coordinates)));
  else if (g) pts.push(...points(g.coordinates));
  if (!pts.length) return ['', ''];
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const r = (n) => Math.round(n * 1e7) / 1e7;
  return [r((Math.min(...xs) + Math.max(...xs)) / 2), r((Math.min(...ys) + Math.max(...ys)) / 2)];
}

const csvCell = (v) => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') v = JSON.stringify(v);
  v = String(v);
  return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
};

/** UTF-8 含 BOM，Excel 直接開啟中文不亂碼。非點狀物件的 lng/lat 為外框中心點 */
function toCsv(fc) {
  const keys = [];
  for (const f of fc.features) for (const k of Object.keys(f.properties || {})) if (!keys.includes(k)) keys.push(k);
  const rows = [keys.concat(['geometry_type', 'lng', 'lat']).map(csvCell).join(',')];
  for (const f of fc.features) {
    const p = f.properties || {}, g = f.geometry || {};
    const [lng, lat] = centerOf(g);
    rows.push(keys.map((k) => csvCell(p[k])).concat([csvCell(g.type || ''), lng, lat]).join(','));
  }
  return '\ufeff' + rows.join('\r\n') + '\r\n';
}

const xml = (s) => String(s === null || s === undefined ? '' : s)
  .replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
const pos = (c) => `${c[0]},${c[1]},0`;
const ring = (r) => `<LinearRing><coordinates>${r.map(pos).join(' ')}</coordinates></LinearRing>`;
const polygon = (rings) => '<Polygon>' +
  `<outerBoundaryIs>${ring(rings[0])}</outerBoundaryIs>` +
  rings.slice(1).map((h) => `<innerBoundaryIs>${ring(h)}</innerBoundaryIs>`).join('') + '</Polygon>';

function geomKml(g) {
  switch (g && g.type) {
    case 'Point': return `<Point><coordinates>${pos(g.coordinates)}</coordinates></Point>`;
    case 'LineString': return `<LineString><coordinates>${g.coordinates.map(pos).join(' ')}</coordinates></LineString>`;
    case 'Polygon': return polygon(g.coordinates);
    case 'MultiPoint': return `<MultiGeometry>${g.coordinates.map((c) => geomKml({ type: 'Point', coordinates: c })).join('')}</MultiGeometry>`;
    case 'MultiLineString': return `<MultiGeometry>${g.coordinates.map((c) => geomKml({ type: 'LineString', coordinates: c })).join('')}</MultiGeometry>`;
    case 'MultiPolygon': return `<MultiGeometry>${g.coordinates.map(polygon).join('')}</MultiGeometry>`;
    case 'GeometryCollection': return `<MultiGeometry>${g.geometries.map(geomKml).join('')}</MultiGeometry>`;
    default: return '';
  }
}

function toKml(fc, docName, titleField) {
  const marks = fc.features.map((f) => {
    const p = f.properties || {};
    const title = p[titleField] || p.name || p['名稱'] || '';
    const data = Object.keys(p).map((k) => {
      const v = typeof p[k] === 'object' && p[k] !== null ? JSON.stringify(p[k]) : p[k];
      return `<Data name="${xml(k)}"><value>${xml(v)}</value></Data>`;
    }).join('');
    return `<Placemark><name>${xml(title)}</name><ExtendedData>${data}</ExtendedData>${geomKml(f.geometry)}</Placemark>`;
  });
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(docName)}</name>${marks.join('')}</Document></kml>\n`;
}

module.exports = { toCsv, toKml, centerOf };
