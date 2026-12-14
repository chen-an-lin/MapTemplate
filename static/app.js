/* =====================================================================
   圖台前端：向後端取得「資源目錄」，每個資源依類型載入
     vector（點／線／面）→ 後端即時產生 GeoJSON → L.geoJSON
     tile                → L.tileLayer（WMTS / XYZ）
     wms                 → L.tileLayer.wms
     image               → 圖片疊合（範圍／四角點／多點控制點，網格由後端算好）
   資源可帶：params（篩選參數）、refresh（自動更新秒數）、bbox（依地圖範圍載入）、
            style.colorBy（依數值分級或依類別設色）
   ===================================================================== */
(function () {
  'use strict';

  /* ---------- 全域狀態 ---------- */
  let leafletMap = null;
  let currentBase = null;
  const baseLayers = {};
  const layerStore = new Map();   // id -> { cfg, layer, container, geo, visible, opacity, params, timer, el }

  const $ = function (s) { return document.querySelector(s); };
  const esc = function (v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  const KIND_LABEL = { point: '點', line: '線', polygon: '面', tile: '圖磚', wms: 'WMS', image: '圖片' };
  const NO_DATA_COLOR = '#8a8f8f';

  function setStatus(msg, isErr) {
    const el = $('#status');
    el.textContent = msg || '';
    el.classList.toggle('err', !!isErr);
  }

  async function api(url) {
    const res = await fetch(url);
    let body = {};
    try { body = await res.json(); } catch (e) { /* 非 JSON 回應 */ }
    if (!res.ok) throw new Error(body.error || ('HTTP ' + res.status));
    return body;
  }

  function debounce(fn, ms) {
    let t;
    return function () { const a = arguments; clearTimeout(t); t = setTimeout(function () { fn.apply(null, a); }, ms); };
  }

  /* ---------- 地圖與底圖 ---------- */
  function initLeafletMap() {
    leafletMap = L.map('map', { center: [23.52, 120.38], zoom: 10, maxZoom: 18, zoomControl: false, preferCanvas: true });
    L.control.zoom({ position: 'topright' }).addTo(leafletMap);
    L.control.scale({ imperial: false }).addTo(leafletMap);
    leafletMap.createPane('images').style.zIndex = 350;      // 圖片疊合：在底圖之上、點線面之下

    baseLayers.emap = L.tileLayer('https://wmts.nlsc.gov.tw/wmts/EMAP/default/GoogleMapsCompatible/{z}/{y}/{x}',
      { maxZoom: 18, attribution: '© 內政部國土測繪中心' });
    baseLayers.photo = L.tileLayer('https://wmts.nlsc.gov.tw/wmts/PHOTO2/default/GoogleMapsCompatible/{z}/{y}/{x}',
      { maxZoom: 18, attribution: '© 內政部國土測繪中心' });
    baseLayers.osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      { maxZoom: 18, attribution: '© OpenStreetMap' });
    switchBaseMap('emap');

    leafletMap.on('mousemove', function (e) {
      $('#coords').textContent = e.latlng.lat.toFixed(5) + ', ' + e.latlng.lng.toFixed(5);
    });

    // 資源設定 bbox:true：地圖移動後，依目前範圍重新向後端取資料
    leafletMap.on('moveend', debounce(function () {
      layerStore.forEach(function (e) {
        if (e.visible && e.cfg.type === 'vector' && e.cfg.bbox) refreshVector(e).catch(showError(e));
      });
    }, 300));
  }

  function switchBaseMap(type) {
    if (currentBase) leafletMap.removeLayer(currentBase);
    currentBase = baseLayers[type];
    if (currentBase) currentBase.addTo(leafletMap).bringToBack();
  }

  /* ---------- 設色 ---------- */
  // style.colorBy：{ field, map:{值:顏色} } 依類別；{ field, breaks:[…], colors:[…] } 依數值分級
  function colorOf(cfg, props) {
    const cb = cfg.style.colorBy;
    if (!cb) return cfg.style.color || '#2563eb';
    const v = props ? props[cb.field] : undefined;
    if (cb.map) return cb.map[v] || cb.fallback || NO_DATA_COLOR;
    const n = Number(v);
    if (v === null || v === undefined || v === '' || !isFinite(n)) return NO_DATA_COLOR;
    const i = cb.breaks.findIndex(function (b) { return n < b; });
    return cb.colors[i < 0 ? cb.colors.length - 1 : i];
  }

  function legendHtml(cfg) {
    const cb = cfg.style.colorBy;
    if (!cb) return '';
    let items = [];
    if (cb.map) {
      items = Object.keys(cb.map).map(function (k) { return [cb.map[k], k]; });
    } else {
      const b = cb.breaks.map(function (n) { return Number(n).toLocaleString('en-US'); });   // 1,000 這種千分位
      items = cb.colors.map(function (c, i) {
        const label = i === 0 ? '< ' + b[0] : (i === b.length ? '≥ ' + b[b.length - 1] : b[i - 1] + ' – ' + b[i]);
        return [c, label];
      });
    }
    items.push([NO_DATA_COLOR, '無資料']);
    return '<div class="legend">' + (cb.title ? '<div class="legend-title">' + esc(cb.title) + '</div>' : '') +
      items.map(function (it) {
        return '<span class="legend-item"><i style="background:' + esc(it[0]) + '"></i>' + esc(it[1]) + '</span>';
      }).join('') + '</div>';
  }

  /* ---------- 向量圖層 ---------- */
  function dotIcon(color, size) {
    return L.divIcon({
      html: '<div style="width:' + size + 'px;height:' + size + 'px;border-radius:50%;background:' + color +
            ';border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.3)"></div>',
      className: '', iconSize: [size, size], iconAnchor: [size / 2, size / 2]
    });
  }

  function popupHtml(cfg, props) {
    props = props || {};
    const keys = Object.keys(props);
    if (!keys.length) return null;
    const title = (cfg.popup_title && props[cfg.popup_title]) || props.name || props['名稱'] || '';
    const rows = keys.map(function (k) {
      let v = props[k];
      if (v !== null && typeof v === 'object') v = JSON.stringify(v);
      return '<tr><th>' + esc(k) + '</th><td>' + esc(v) + '</td></tr>';
    }).join('');
    return (title ? '<div class="popup-title">' + esc(title) + '</div>' : '') +
           '<table class="popup-table">' + rows + '</table>';
  }

  function walk(layer, fn) {
    if (layer.eachLayer) layer.eachLayer(function (c) { walk(c, fn); });
    else fn(layer);
  }

  function fillBase(cfg) { return cfg.style.fillOpacity != null ? cfg.style.fillOpacity : 0.25; }

  function applyOpacity(entry) {
    const op = entry.opacity;
    if (entry.cfg.type !== 'vector') {
      if (entry.layer && entry.layer.setOpacity) entry.layer.setOpacity(op);
      return;
    }
    if (!entry.geo) return;
    const fb = fillBase(entry.cfg);
    walk(entry.geo, function (l) {
      if (l.setOpacity) l.setOpacity(op);                       // 一般標記（叢集用）
      else if (l.setStyle) l.setStyle({ opacity: op, fillOpacity: (l instanceof L.CircleMarker) ? op : fb * op });
    });
  }

  function createContainer(cfg) {
    const color = cfg.style.color || '#2563eb';
    if (!cfg.style.cluster) return L.layerGroup();
    return L.markerClusterGroup({
      showCoverageOnHover: false, maxClusterRadius: 40, spiderfyOnMaxZoom: true, chunkedLoading: true,
      iconCreateFunction: function (c) {
        return L.divIcon({
          html: '<div class="cluster-dot" style="width:30px;height:30px;background:' + color + '">' + c.getChildCount() + '</div>',
          className: '', iconSize: [30, 30]
        });
      }
    });
  }

  function renderVector(entry, gj) {
    const cfg = entry.cfg, st = cfg.style, op = entry.opacity;

    entry.refreshing = true;                         // 重繪會關閉 popup；記下目前開著的物件，重繪後再打開
    const reopenId = entry.openId;
    entry.container.clearLayers();
    entry.geo = L.geoJSON(gj, {
      interactive: st.interactive !== false,           // false：不攔截點擊（例如行政區界線）
      style: function (f) {
        const c = colorOf(cfg, f.properties);
        return { color: st.outline || c, fillColor: c, weight: st.weight || 3, opacity: op, fillOpacity: fillBase(cfg) * op };
      },
      pointToLayer: function (f, ll) {
        const c = colorOf(cfg, f.properties), r = st.radius || 7;
        return st.cluster
          ? L.marker(ll, { icon: dotIcon(c, r * 2) })
          : L.circleMarker(ll, { radius: r, color: '#fff', weight: 2, fillColor: c, fillOpacity: op, opacity: op });
      },
      onEachFeature: function (f, layer) {
        if (st.label && f.properties && f.properties[st.label]) {     // style.label：在物件中央顯示名稱
          layer.bindTooltip(esc(f.properties[st.label]), { permanent: true, direction: 'center', className: 'map-label', opacity: 1 });
        }
        const html = popupHtml(cfg, f.properties);
        if (!html) return;
        layer.bindPopup(html, { maxWidth: 360 });
        layer.on('popupopen', function () { entry.openId = f.id; });
        layer.on('popupclose', function () { if (!entry.refreshing) entry.openId = null; });
      }
    });
    entry.container.addLayer(entry.geo);
    applyOpacity(entry);
    entry.refreshing = false;

    if (reopenId != null) {
      walk(entry.geo, function (l) {
        if (l.feature && l.feature.id === reopenId) { try { l.openPopup(); } catch (e) { /* 叢集中的點可能暫時不可見 */ } }
      });
    }

    const m = gj._meta || {};
    let text = (m.count != null ? m.count : (gj.features || []).length) + ' 筆';
    if (m.truncated) text += '（已達單次上限，請放大地圖縮小範圍）';
    if (m.info) text += '　' + m.info;
    if (m.notice) text += '　⚠ ' + m.notice;
    if (m.generated_at) text += '　更新 ' + new Date(m.generated_at).toLocaleTimeString('zh-TW', { hour12: false });
    setMeta(entry, text, false);
  }

  /* ---------- 圖片疊合 ---------- */
  // 用 canvas 當 ImageOverlay 的內容（和 L.SVGOverlay 同樣的做法）；不需要 toDataURL，跨網域圖片也能顯示
  const CanvasOverlay = L.ImageOverlay.extend({
    _initImage: function () {
      const el = this._image = this._url;
      L.DomUtil.addClass(el, 'leaflet-image-layer');
      if (this._zoomAnimated) L.DomUtil.addClass(el, 'leaflet-zoom-animated');
      el.onselectstart = L.Util.falseFn;
      el.onmousemove = L.Util.falseFn;
    }
  });

  function loadImage(url) {
    return new Promise(function (ok, fail) {
      const img = new Image();
      img.onload = function () { ok(img); };
      img.onerror = function () { fail(new Error('圖片載入失敗：' + url)); };
      img.src = url;
    });
  }

  // 把三角形 s（圖片像素）仿射貼到三角形 d（canvas 像素）
  function drawTriangle(ctx, img, W, H, s, d) {
    const ux1 = s[1][0] - s[0][0], uy1 = s[1][1] - s[0][1], ux2 = s[2][0] - s[0][0], uy2 = s[2][1] - s[0][1];
    const det = ux1 * uy2 - ux2 * uy1;
    if (!det) return;
    const vx1 = d[1][0] - d[0][0], vy1 = d[1][1] - d[0][1], vx2 = d[2][0] - d[0][0], vy2 = d[2][1] - d[0][1];
    const a = (vx1 * uy2 - vx2 * uy1) / det, c = (vx2 * ux1 - vx1 * ux2) / det;
    const b = (vy1 * uy2 - vy2 * uy1) / det, e = (vy2 * ux1 - vy1 * ux2) / det;
    const cx = (d[0][0] + d[1][0] + d[2][0]) / 3, cy = (d[0][1] + d[1][1] + d[2][1]) / 3;
    ctx.save();
    ctx.beginPath();
    d.forEach(function (p, i) {                       // 外擴約 0.8 像素，避免三角形之間出現細縫
      const dx = p[0] - cx, dy = p[1] - cy, len = Math.hypot(dx, dy) || 1, k = (len + 0.8) / len;
      if (i) ctx.lineTo(cx + dx * k, cy + dy * k); else ctx.moveTo(cx + dx * k, cy + dy * k);
    });
    ctx.closePath();
    ctx.clip();
    ctx.setTransform(a, b, c, e, d[0][0] - a * s[0][0] - c * s[0][1], d[0][1] - b * s[0][0] - e * s[0][1]);
    ctx.drawImage(img, 0, 0, W, H);
    ctx.restore();
  }

  // cfg.image.mesh：圖片上 (n+1)×(n+1) 個格點（由左上往右、再往下）對應的 [經度, 緯度]
  async function buildImageLayer(cfg, opacity) {
    const im = cfg.image, src = cfg.source;
    const opts = { opacity: opacity, attribution: src.attribution || '', pane: 'images', interactive: false };
    if (im.mode === 'bounds') return L.imageOverlay(src.url, im.bounds, opts);

    const img = await loadImage(src.url);
    const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height, n = im.n;
    const crs = L.CRS.EPSG3857;                       // 在 Web Mercator 上排版，和地圖一致
    const pts = im.mesh.map(function (p) { return crs.project(L.latLng(p[1], p[0])); });
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    pts.forEach(function (p) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); });
    // canvas 解析度：約為原圖的 1.5 倍，最長邊不超過 4096（瀏覽器限制）
    const span = Math.max(x1 - x0, y1 - y0);
    const k = Math.min(4096, Math.max(W, H) * 1.5) / span;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil((x1 - x0) * k));
    canvas.height = Math.max(1, Math.ceil((y1 - y0) * k));
    const ctx = canvas.getContext('2d');
    const dst = pts.map(function (p) { return [(p.x - x0) * k, (y1 - p.y) * k]; });
    const srcPx = function (i, j) { return [i / n * W, j / n * H]; };
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
        drawTriangle(ctx, img, W, H, [srcPx(i, j), srcPx(i + 1, j), srcPx(i + 1, j + 1)], [dst[a], dst[b], dst[d]]);
        drawTriangle(ctx, img, W, H, [srcPx(i, j), srcPx(i + 1, j + 1), srcPx(i, j + 1)], [dst[a], dst[d], dst[c]]);
      }
    }
    const bounds = L.latLngBounds(crs.unproject(L.point(x0, y0)), crs.unproject(L.point(x1, y1)));
    return new CanvasOverlay(canvas, bounds, opts);
  }

  /* ---------- 向後端取資料（參數、bbox） ---------- */
  function queryString(entry, withBbox) {
    const p = new URLSearchParams();
    Object.keys(entry.params).forEach(function (k) {
      const v = entry.params[k];
      if (v !== '' && v != null) p.set(k, v);
    });
    if (withBbox) {
      const b = leafletMap.getBounds();
      p.set('bbox', [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(function (n) { return n.toFixed(6); }).join(','));
    }
    return p.toString();
  }

  async function refreshVector(entry) {
    const qs = queryString(entry, !!entry.cfg.bbox);
    setMeta(entry, '載入中…', false);
    renderVector(entry, await api(entry.cfg.data_url + (qs ? '?' + qs : '')));
  }

  function updateDownloadLinks(entry) {
    const qs = queryString(entry, false);
    entry.el.querySelectorAll('a[data-url]').forEach(function (a) {
      const base = a.dataset.url;
      a.href = base + (qs ? (base.indexOf('?') < 0 ? '?' : '&') + qs : '');
    });
  }

  /* ---------- 建立圖層 ---------- */
  async function buildLayer(entry) {
    const cfg = entry.cfg, src = cfg.source || {};
    if (cfg.type === 'vector') {
      entry.container = createContainer(cfg);
      entry.layer = entry.container;
      await refreshVector(entry);
    } else if (cfg.type === 'tile') {
      entry.layer = L.tileLayer(src.url, { attribution: src.attribution || '', maxZoom: src.maxZoom || 18, opacity: entry.opacity });
    } else if (cfg.type === 'image') {
      entry.layer = await buildImageLayer(cfg, entry.opacity);
      setMeta(entry, cfg.image.info, false);
    } else if (cfg.type === 'wms') {
      entry.layer = L.tileLayer.wms(src.url, {
        layers: src.layers, format: src.format || 'image/png', transparent: true,
        version: src.version || '1.3.0', attribution: src.attribution || '', opacity: entry.opacity
      });
    } else {
      throw new Error('不支援的資源類型：' + cfg.type);
    }
  }

  function stopTimer(entry) { if (entry.timer) { clearInterval(entry.timer); entry.timer = null; } }
  function startTimer(entry) {
    stopTimer(entry);
    if (!entry.cfg.refresh) return;
    entry.timer = setInterval(function () {
      if (!document.hidden && entry.visible) refreshVector(entry).catch(showError(entry));
    }, entry.cfg.refresh * 1000);
  }

  async function setLayerVisible(id, on) {
    const entry = layerStore.get(id);
    if (!entry) return;
    const cb = entry.el.querySelector('input[type=checkbox]');
    try {
      if (on) {
        if (!entry.layer) await buildLayer(entry);
        else if (entry.cfg.type === 'vector') await refreshVector(entry);
        entry.layer.addTo(leafletMap);
        entry.visible = true;
        startTimer(entry);
      } else {
        if (entry.layer) leafletMap.removeLayer(entry.layer);
        entry.visible = false;
        stopTimer(entry);
      }
    } catch (err) {
      entry.visible = false;
      stopTimer(entry);
      showError(entry)(err);
    }
    cb.checked = entry.visible;
    entry.el.classList.toggle('on', entry.visible);
  }

  async function zoomToLayer(id) {
    const entry = layerStore.get(id);
    if (!entry || (entry.cfg.type !== 'vector' && entry.cfg.type !== 'image')) return;
    if (!entry.visible) await setLayerVisible(id, true);
    if (entry.cfg.type === 'image') {
      if (entry.layer) leafletMap.fitBounds(entry.layer.getBounds(), { padding: [40, 40] });
      return;
    }
    if (!fitEntry(entry)) setStatus('「' + entry.cfg.name + '」目前沒有可定位的物件', true);
  }

  // 縮放到圖層範圍；若有物件被標記為 focus（Feature 的 focus: true），只縮放到那些物件
  function fitEntry(entry) {
    if (!entry.geo) return false;
    let b = null;
    walk(entry.geo, function (l) {
      if (l.feature && l.feature.focus && l.getBounds) {
        const lb = l.getBounds();
        if (lb.isValid()) b = b ? b.extend(lb) : L.latLngBounds(lb.getSouthWest(), lb.getNorthEast());
      }
    });
    if (!b) b = entry.geo.getBounds();
    if (!b || !b.isValid()) return false;
    leafletMap.fitBounds(b, { padding: [40, 40], maxZoom: 16 });
    return true;
  }

  // 連動選單可以多層（縣市 → 鄉鎮 → 村里）：父參數改變時，依序重設它底下每一層
  async function cascade(entry, parentName) {
    const deps = (entry.cfg.params || []).filter(function (p) { return p.depends_on === parentName; });
    for (const d of deps) {
      await updateOptions(entry, d);
      await cascade(entry, d.name);
    }
  }

  // 連動選單：父參數改變後，向後端重新取得子參數（例如縣市 → 鄉鎮）的選項
  async function updateOptions(entry, def) {
    entry.params[def.name] = '';
    const qs = queryString(entry, false);
    const res = await api('/api/resources/' + encodeURIComponent(entry.cfg.id) + '/options?param=' + encodeURIComponent(def.name) + (qs ? '&' + qs : ''));
    const sel = entry.el.querySelector('select[data-param="' + def.name + '"]');
    if (!sel) return;
    sel.innerHTML = (res.options || []).map(function (o) {
      return '<option value="' + esc(o) + '">' + esc(o === '' ? (def.empty_label || '全部') : o) + '</option>';
    }).join('');
    sel.value = '';
  }

  function setMeta(entry, text, isErr) {
    const m = entry.el.querySelector('.meta');
    m.textContent = text || '';
    m.classList.toggle('err', !!isErr);
  }
  function showError(entry) {
    return function (err) { setMeta(entry, '載入失敗：' + err.message, true); setStatus('「' + entry.cfg.name + '」載入失敗', true); };
  }

  /* ---------- 側欄清單 ---------- */
  function groupList(name) {
    const root = $('#layers');
    let g = Array.prototype.find.call(root.children, function (x) { return x.dataset.group === name; });
    if (!g) {
      g = document.createElement('section');
      g.className = 'group';
      g.dataset.group = name;
      g.innerHTML = '<h2>' + esc(name) + '</h2><ul></ul>';
      root.appendChild(g);
    }
    return g.querySelector('ul');
  }

  function paramControl(p) {
    const attrs = ' data-param="' + esc(p.name) + '"';
    let ctl;
    if (p.type === 'select') {
      ctl = '<select' + attrs + '>' + (p.options || []).map(function (o) {
        return '<option value="' + esc(o) + '"' + (String(o) === String(p.default) ? ' selected' : '') + '>' + esc(o === '' ? (p.empty_label || '全部') : o) + '</option>';
      }).join('') + '</select>';
    } else if (p.type === 'number') {
      ctl = '<input type="number"' + attrs + ' value="' + esc(p.default) + '"' +
            (p.min != null ? ' min="' + p.min + '"' : '') + (p.max != null ? ' max="' + p.max + '"' : '') +
            (p.step != null ? ' step="' + p.step + '"' : '') + '>';
    } else {
      ctl = '<input type="text"' + attrs + ' value="' + esc(p.default) + '" placeholder="' + esc(p.placeholder || '') + '">';
    }
    return '<label class="param"><span>' + esc(p.label) + '</span>' + ctl + '</label>';
  }

  function addLayerItem(cfg) {
    cfg.style = cfg.style || {};
    const entry = { cfg: cfg, layer: null, container: null, geo: null, visible: false, opacity: 1,
                    params: {}, timer: null, openId: null, refreshing: false, el: null };
    (cfg.params || []).forEach(function (p) { entry.params[p.name] = p.default; });

    const li = document.createElement('li');
    li.dataset.id = cfg.id;
    const swatch = cfg.style.colorBy ? '' : (cfg.style.color ? 'background:' + esc(cfg.style.color) : '');
    const downloads = (cfg.downloads || []).map(function (d) {
      return '<a class="mini" data-url="' + esc(d.url) + '" href="' + esc(d.url) + '" download>' + esc(d.label) + '</a>';
    }).join('');
    li.innerHTML =
      '<div class="row">' +
        '<label><input type="checkbox"><span class="swatch ' + (cfg.style.colorBy ? 'multi' : '') + '" style="' + swatch + '"></span>' +
        '<span class="name" title="' + esc(cfg.name) + '">' + esc(cfg.name) + '</span></label>' +
        '<span class="tag">' + esc(KIND_LABEL[cfg.kind] || cfg.kind) + '</span>' +
        (cfg.type === 'vector' || cfg.type === 'image' ? '<button type="button" class="mini" data-act="zoom" title="縮放至圖層">定位</button>' : '') +
      '</div>' +
      '<div class="extra">' +
        '<div class="meta"></div>' +
        (cfg.params || []).map(paramControl).join('') +
        '<div class="line">透明度 <input type="range" min="0.1" max="1" step="0.05" value="1" aria-label="透明度"></div>' +
        legendHtml(cfg) +
        (downloads ? '<div class="line">下載 ' + downloads + '</div>' : '') +
      '</div>';
    entry.el = li;
    layerStore.set(cfg.id, entry);
    groupList(cfg.group || '其他').appendChild(li);
    return entry;
  }

  function bindListEvents() {
    const root = $('#layers');
    const reload = debounce(function (entry) {
      updateDownloadLinks(entry);
      if (!entry.visible) return;
      refreshVector(entry).then(function () { if (entry.cfg.fit) fitEntry(entry); }).catch(showError(entry));
    }, 400);

    root.addEventListener('change', function (e) {
      const li = e.target.closest('li');
      if (!li) return;
      const entry = layerStore.get(li.dataset.id);
      if (e.target.type === 'checkbox') { setLayerVisible(li.dataset.id, e.target.checked); return; }
      if (e.target.dataset.param && e.target.tagName === 'SELECT') {
        const name = e.target.dataset.param;
        entry.params[name] = e.target.value;
        const hasDeps = (entry.cfg.params || []).some(function (p) { return p.depends_on === name; });
        if (hasDeps) cascade(entry, name).then(function () { reload(entry); }).catch(showError(entry));
        else reload(entry);
      }
    });

    root.addEventListener('input', function (e) {
      const li = e.target.closest('li');
      if (!li) return;
      const entry = layerStore.get(li.dataset.id);
      if (e.target.type === 'range') { entry.opacity = +e.target.value; applyOpacity(entry); return; }
      if (e.target.dataset.param && e.target.tagName === 'INPUT') {
        entry.params[e.target.dataset.param] = e.target.value;
        reload(entry);
      }
    });

    root.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-act="zoom"]');
      if (btn) zoomToLayer(btn.closest('li').dataset.id);
    });

    $('#search').addEventListener('input', function (e) {
      const kw = e.target.value.trim().toLowerCase();
      layerStore.forEach(function (entry) {
        entry.el.classList.toggle('hidden', !!kw && entry.cfg.name.toLowerCase().indexOf(kw) < 0);
      });
    });
  }

  /* ---------- 啟動 ---------- */
  async function start() {
    initLeafletMap();
    bindListEvents();
    $('#basemap').addEventListener('change', function (e) { switchBaseMap(e.target.value); });
    $('#toggle').addEventListener('click', function () { $('#sidebar').classList.toggle('open'); });

    try {
      const list = await api('/api/resources');
      list.forEach(addLayerItem);
      setStatus('共 ' + list.length + ' 個資源，勾選即可載入');
      for (const cfg of list) if (cfg.default_on) await setLayerVisible(cfg.id, true);
    } catch (err) {
      setStatus('無法取得資源目錄：' + err.message, true);
    }
  }

  start();
})();
