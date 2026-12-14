'use strict';
/* 啟動時載入 resources/ 內所有資源檔。新增圖層 = 在 resources/ 放一個 .js 檔。 */
const fs = require('fs');
const path = require('path');

function load() {
  const dir = path.join(__dirname, '..', 'resources');
  const items = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.js')).sort()) {
    const mod = require(path.join(dir, file));
    (Array.isArray(mod) ? mod : [mod]).forEach((r) => items.push(Object.assign({ _file: file }, r)));
  }

  const ids = new Set();
  for (const r of items) {
    r.type = r.type || 'vector';
    if (!/^[\w-]+$/.test(r.id || '')) throw new Error(`${r._file}：id 只能用英數、底線、連字號`);
    if (ids.has(r.id)) throw new Error(`${r._file}：id「${r.id}」重複`);
    ids.add(r.id);
    if (r.type === 'vector' && typeof r.generate !== 'function') throw new Error(`${r._file}：vector 資源需要 generate()`);
    if (r.type !== 'vector' && !(r.source && r.source.url)) throw new Error(`${r._file}：${r.type} 資源需要 source.url`);
    r.params = r.params || [];
    r.style = r.style || {};
  }
  return items.sort((a, b) => (a.order ?? 999) - (b.order ?? 999));
}

module.exports = { load };
