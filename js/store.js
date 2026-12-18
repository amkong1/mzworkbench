/* ===== 数据层：localStorage + IndexedDB 图片 ===== */
(function (global) {
  'use strict';

  const KEY = 'mua.workbench.v1';
  const DB_NAME = 'mua-workbench';
  const DB_VER = 1;
  const STORE_IMG = 'images';

  const DEFAULTS = {
    version: 1,
    settings: {
      shopName: '美妆工作台',
      slogan: '专注精致妆容 · 用心服务每位顾客',
      avatar: null,
      theme: 'auto',
      makeupTypes: ['新娘妆', '中式跟妆', '日常妆', '写真妆', '晚宴妆', '其他'],
      workCategories: ['新娘造型', '中式跟妆', '日常妆', '写真', '创意妆'],
      incomeCategories: ['妆造服务', '跟妆服务', '试妆定金', '教学', '其他'],
      expenseCategories: ['化妆品', '交通', '道具租借', '场地', '宣传推广', '其他'],
      payMethods: ['微信', '支付宝', '现金', '转账'],
      lastBackupAt: null
    },
    appointments: [],
    records: [],
    works: [],
    links: []
  };

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  let state = null;

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* 通知云同步层（sync.js 未加载时静默跳过） */
  function notifyChange() {
    if (global.Sync && typeof global.Sync.onLocalChange === 'function') {
      try { global.Sync.onLocalChange(); } catch (e) { /* 同步层异常不影响本地保存 */ }
    }
  }
  function notifyClear() {
    if (global.Sync && typeof global.Sync.onLocalClear === 'function') {
      try { global.Sync.onLocalClear(); } catch (e) {}
    }
  }

  function load() {
    if (state) return state;
    let raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { raw = null; }
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        state = Object.assign(clone(DEFAULTS), parsed);
        state.settings = Object.assign(clone(DEFAULTS.settings), parsed.settings || {});
        ['appointments', 'records', 'works', 'links'].forEach(k => {
          if (!Array.isArray(state[k])) state[k] = [];
        });
        ['makeupTypes', 'workCategories', 'incomeCategories', 'expenseCategories', 'payMethods'].forEach(k => {
          if (!Array.isArray(state.settings[k]) || !state.settings[k].length) {
            state.settings[k] = clone(DEFAULTS.settings[k]);
          }
        });
      } catch (e) {
        console.warn('数据解析失败，使用默认数据', e);
        state = clone(DEFAULTS);
      }
    } else {
      state = clone(DEFAULTS);
    }
    return state;
  }

  let saveTimer = null;
  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(KEY, JSON.stringify(state));
        notifyChange();
      } catch (e) {
        console.error('保存失败', e);
        if (global.UI && UI.toast) UI.toast('本地存储已满，请先导出备份或清理作品图片');
      }
    }, 60);
  }

  function data() { return load(); }

  function settings() { return load().settings; }

  function updateSettings(patch) {
    Object.assign(load().settings, patch);
    persist();
    return load().settings;
  }

  function coll(name) {
    const s = load();
    if (!Array.isArray(s[name])) s[name] = [];
    return s[name];
  }

  function all(name) { return coll(name).slice(); }

  function find(name, id) { return coll(name).find(x => x.id === id) || null; }

  function add(name, item) {
    const rec = Object.assign({ id: uid(name.slice(0, 3)), createdAt: Date.now() }, item);
    coll(name).unshift(rec);
    persist();
    return rec;
  }

  function update(name, id, patch) {
    const rec = find(name, id);
    if (!rec) return null;
    Object.assign(rec, patch, { updatedAt: Date.now() });
    persist();
    return rec;
  }

  function remove(name, id) {
    const arr = coll(name);
    const i = arr.findIndex(x => x.id === id);
    if (i > -1) arr.splice(i, 1);
    persist();
    return i > -1;
  }

  /* ---------- IndexedDB 图片 ---------- */
  let dbPromise = null;
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!global.indexedDB) return reject(new Error('浏览器不支持 IndexedDB'));
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_IMG)) {
          db.createObjectStore(STORE_IMG, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbPromise;
  }

  async function tx(mode, fn) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE_IMG, mode);
      const store = t.objectStore(STORE_IMG);
      const out = fn(store);
      t.oncomplete = () => resolve(out && out.result !== undefined ? out.result : out);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }

  async function putImage(id, full, thumb) {
    await tx('readwrite', s => s.put({ id, full, thumb, at: Date.now() }));
    return id;
  }

  async function getImage(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE_IMG, 'readonly');
      const req = t.objectStore(STORE_IMG).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async function getAllImages() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE_IMG, 'readonly');
      const req = t.objectStore(STORE_IMG).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function getAllImageKeys() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE_IMG, 'readonly');
      const req = t.objectStore(STORE_IMG).getAllKeys();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async function countImages() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE_IMG, 'readonly');
      const req = t.objectStore(STORE_IMG).count();
      req.onsuccess = () => resolve(req.result || 0);
      req.onerror = () => reject(req.error);
    });
  }

  async function deleteImage(id) {
    await tx('readwrite', s => s.delete(id));
    releaseCachedURL(id);
    notifyChange();
  }

  async function clearImages() {
    await tx('readwrite', s => s.clear());
  }

  /* 图片 -> 压缩 blob */
  function loadImgEl(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { resolve({ img, url }); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('图片读取失败')); };
      img.src = url;
    });
  }

  function canvasToBlob(canvas, quality) {
    return new Promise(resolve => {
      if (canvas.toBlob) {
        canvas.toBlob(b => resolve(b), 'image/jpeg', quality);
      } else {
        const data = canvas.toDataURL('image/jpeg', quality);
        resolve(dataURLtoBlob(data));
      }
    });
  }

  function dataURLtoBlob(dataurl) {
    const arr = dataurl.split(',');
    const mime = (arr[0].match(/:(.*?);/) || [])[1] || 'image/jpeg';
    const bin = atob(arr[1]);
    const len = bin.length;
    const u8 = new Uint8Array(len);
    for (let i = 0; i < len; i++) u8[i] = bin.charCodeAt(i);
    return new Blob([u8], { type: mime });
  }

  async function compressImage(file, maxSide, quality) {
    const { img, url } = await loadImgEl(file);
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    const scale = Math.min(1, maxSide / Math.max(w, h));
    w = Math.round(w * scale) || 1;
    h = Math.round(h * scale) || 1;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    URL.revokeObjectURL(url);
    return canvasToBlob(canvas, quality);
  }

  /* 保存一张作品图：返回 imageId */
  async function saveImageFile(file) {
    const id = uid('img');
    const full = await compressImage(file, 1440, 0.82);
    const thumb = await compressImage(file, 400, 0.7);
    await putImage(id, full, thumb);
    notifyChange();
    return id;
  }

  async function deleteImageFiles(ids) {
    for (const id of ids) {
      try { await deleteImage(id); } catch (e) { /* 忽略 */ }
    }
  }

  /* 对象 URL 缓存（LRU 上限，图片多时内存不会一直涨） */
  const URL_CACHE_MAX = 120;
  const urlCache = new Map();

  function revokeURL(u) {
    if (!u) return;
    try { URL.revokeObjectURL(u); } catch (e) { /* 忽略 */ }
  }

  function cacheGet(key) {
    if (!urlCache.has(key)) return null;
    const u = urlCache.get(key);
    urlCache.delete(key);
    urlCache.set(key, u); // 移到队尾 = 最近使用
    return u;
  }

  function cacheSet(key, u) {
    if (urlCache.has(key)) {
      revokeURL(urlCache.get(key));
      urlCache.delete(key);
    }
    urlCache.set(key, u);
    while (urlCache.size > URL_CACHE_MAX) {
      const oldest = urlCache.keys().next().value;
      const old = urlCache.get(oldest);
      urlCache.delete(oldest);
      revokeURL(old);
    }
  }

  function releaseCachedURL(id) {
    ['t', 'f'].forEach(k => {
      const key = id + ':' + k;
      if (urlCache.has(key)) {
        revokeURL(urlCache.get(key));
        urlCache.delete(key);
      }
    });
  }

  function clearURLCache() {
    urlCache.forEach(u => revokeURL(u));
    urlCache.clear();
  }

  async function imageURL(id, thumb) {
    const key = id + (thumb ? ':t' : ':f');
    const hit = cacheGet(key);
    if (hit) return hit;
    const ready = r => !!(r && (thumb ? (r.thumb && r.thumb.size) : (r.full && r.full.size)));
    let rec = await getImage(id);
    // 本地没有（例如从云端拉取数据到新设备）：尝试从云端按需下载
    if (!ready(rec) && global.Sync && typeof global.Sync.ensureImage === 'function') {
      try {
        await global.Sync.ensureImage(id, !!thumb);
        rec = await getImage(id);
      } catch (e) { /* 远程获取失败，按无图处理 */ }
    }
    if (!rec) return null;
    const blob = thumb
      ? ((rec.thumb && rec.thumb.size) ? rec.thumb : rec.full)
      : ((rec.full && rec.full.size) ? rec.full : rec.thumb);
    if (!blob || !blob.size) return null;
    const u = URL.createObjectURL(blob);
    cacheSet(key, u);
    return u;
  }

  async function storageEstimate() {
    if (navigator.storage && navigator.storage.estimate) {
      try {
        const est = await navigator.storage.estimate();
        return { usage: est.usage || 0, quota: est.quota || 0 };
      } catch (e) { return null; }
    }
    return null;
  }

  /* ---------- 备份 ---------- */
  function blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }

  async function exportAll() {
    const images = await getAllImages();
    const imgs = [];
    for (const im of images) {
      imgs.push({
        id: im.id,
        full: im.full ? await blobToDataURL(im.full) : null,
        thumb: im.thumb ? await blobToDataURL(im.thumb) : null
      });
    }
    return {
      app: 'mua-workbench',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: clone(load()),
      images: imgs
    };
  }

  /* 逐张读图拼成 Blob：任意时刻内存里只有一张图的 base64，图片多也不会卡死 */
  async function exportBackupBlob(onProgress) {
    const head = JSON.stringify({
      app: 'mua-workbench',
      version: 1,
      exportedAt: new Date().toISOString(),
      data: clone(load())
    });
    const parts = [head.slice(0, -1), ',"images":['];
    const keys = await getAllImageKeys();
    let n = 0;
    for (let i = 0; i < keys.length; i++) {
      const im = await getImage(keys[i]);
      if (!im) continue;
      let s = '{"id":' + JSON.stringify(im.id);
      s += ',"full":' + (im.full ? JSON.stringify(await blobToDataURL(im.full)) : 'null');
      s += ',"thumb":' + (im.thumb ? JSON.stringify(await blobToDataURL(im.thumb)) : 'null');
      s += '}';
      parts.push((n ? ',' : '') + s);
      n++;
      if (onProgress) onProgress(i + 1, keys.length);
      if (i % 4 === 3) await new Promise(r => setTimeout(r, 0));
    }
    parts.push(']}');
    return new Blob(parts, { type: 'application/json' });
  }

  function adoptImportedData(incoming) {
    if (!incoming || typeof incoming !== 'object') throw new Error('文件格式不匹配');
    state = Object.assign(clone(DEFAULTS), incoming);
    state.settings = Object.assign(clone(DEFAULTS.settings), incoming.settings || {});
    ['appointments', 'records', 'works', 'links'].forEach(k => {
      if (!Array.isArray(state[k])) state[k] = [];
    });
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      throw new Error('本地存储空间不足，导入失败');
    }
  }

  async function putImportedImage(im) {
    if (!im || !im.id) return;
    const full = im.full ? dataURLtoBlob(im.full) : new Blob([]);
    const thumb = im.thumb ? dataURLtoBlob(im.thumb) : full;
    await putImage(im.id, full, thumb);
  }

  async function resetImagesForImport() {
    await clearImages();
    clearURLCache();
  }

  async function importAll(payload) {
    if (!payload || payload.app !== 'mua-workbench' || !payload.data) {
      throw new Error('文件格式不匹配');
    }
    adoptImportedData(payload.data);
    await resetImagesForImport();
    // 分批写入图片
    const imgs = payload.images || [];
    for (let i = 0; i < imgs.length; i += 20) {
      const batch = imgs.slice(i, i + 20);
      for (const im of batch) await putImportedImage(im);
      await new Promise(r => setTimeout(r, 0));
    }
    notifyChange();
    return true;
  }

  /* 流式导入备份文件：只整体解析 data（很小），images 逐条解析并写入 IndexedDB，
     不会把整个备份文件和全部 base64 同时读进内存。格式与 exportAll / exportBackupBlob 一致。 */
  async function importBackupFile(file, onProgress) {
    if (!file || typeof file.slice !== 'function') throw new Error('文件格式不匹配');
    const CHUNK = 1024 * 1024;
    const dec = new TextDecoder('utf-8');
    let offset = 0;

    let phase = 'head'; // head -> images -> tail
    let depth = 0;
    let inStr = false, esc = false;
    let expectKey = false, capturingKey = false, keyRaw = '', afterKey = false;
    const headParts = [];
    let collecting = false;
    const elemParts = [];
    let parsedHead = null;
    let applied = false;
    let imgCount = 0;
    const queue = [];

    function fail(msg) { throw new Error(msg || '文件格式不匹配'); }

    function finishHead() {
      let hs = headParts.join('').replace(/[\s,]+$/, '');
      hs += '}';
      let head;
      try { head = JSON.parse(hs); } catch (e) { fail(); }
      if (!head || head.app !== 'mua-workbench' || !head.data) fail();
      parsedHead = head;
    }

    function feed(text) {
      for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (phase === 'tail') return;
        if (phase === 'head') {
          if (inStr) {
            if (capturingKey) {
              if (esc) { keyRaw += c; esc = false; }
              else if (c === '\\') { esc = true; keyRaw += c; }
              else if (c === '"') {
                inStr = false; capturingKey = false;
                if (keyRaw === 'images') afterKey = true;
                else headParts.push('"' + keyRaw + '"');
              } else keyRaw += c;
            } else {
              headParts.push(c);
              if (esc) esc = false;
              else if (c === '\\') esc = true;
              else if (c === '"') inStr = false;
            }
            continue;
          }
          if (afterKey) {
            if (c === '[') { depth++; phase = 'images'; afterKey = false; finishHead(); continue; }
            if (c === ':' || c === ' ' || c === '\n' || c === '\r' || c === '\t') continue;
            fail();
          }
          if (c === '"') {
            if (depth === 1 && expectKey) { inStr = true; capturingKey = true; keyRaw = ''; expectKey = false; }
            else { inStr = true; headParts.push(c); }
            continue;
          }
          headParts.push(c);
          if (c === '{' || c === '[') { depth++; if (depth === 1) expectKey = true; }
          else if (c === '}' || c === ']') { depth--; if (depth === 1) expectKey = false; }
          else if (c === ',' && depth === 1) expectKey = true;
          continue;
        }
        // images 数组：逐个对象收集
        if (inStr) {
          elemParts.push(c);
          if (esc) esc = false;
          else if (c === '\\') esc = true;
          else if (c === '"') inStr = false;
          continue;
        }
        if (!collecting) {
          if (c === '{') { collecting = true; elemParts.push(c); depth++; }
          else if (c === ']') { depth--; phase = 'tail'; }
          else if (c === '"') inStr = true;
          continue;
        }
        elemParts.push(c);
        if (c === '"') inStr = true;
        else if (c === '{' || c === '[') depth++;
        else if (c === '}' || c === ']') {
          depth--;
          if (depth === 2) {
            collecting = false;
            const raw = elemParts.join('');
            elemParts.length = 0;
            let obj;
            try { obj = JSON.parse(raw); } catch (e) { fail('图片数据损坏'); }
            queue.push(obj);
          }
        }
      }
    }

    async function drain() {
      if (parsedHead && !applied) {
        applied = true;
        adoptImportedData(parsedHead.data);
        await resetImagesForImport();
      }
      while (queue.length) {
        await putImportedImage(queue.shift());
        imgCount++;
      }
    }

    while (offset < file.size) {
      const end = Math.min(offset + CHUNK, file.size);
      const buf = await file.slice(offset, end).arrayBuffer();
      offset = end;
      const text = dec.decode(new Uint8Array(buf), { stream: offset < file.size });
      if (text) feed(text);
      if (text || queue.length) await drain();
      if (onProgress) onProgress(offset, file.size);
      await new Promise(r => setTimeout(r, 0));
    }

    if (phase === 'head') throw new Error('文件格式不匹配');
    if (phase !== 'tail' || !parsedHead) throw new Error('备份文件不完整');
    await drain();
    notifyChange();
    return { images: imgCount };
  }

  function clearAll() {
    clearTimeout(saveTimer);
    state = clone(DEFAULTS);
    try { localStorage.removeItem(KEY); } catch (e) {}
    clearURLCache();
    notifyClear();
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  }

  /* 云端拉取：整份替换本地数据（不动本地图片），不触发待同步标记 */
  function replaceData(incoming) {
    adoptImportedData(incoming);
    clearURLCache();
  }

  /* 清理没有任何作品引用的图片（旧版编辑移除图片时遗留的）。
     默认只清 1 小时前的旧图，避免误删刚上传、还没来得及挂到作品上的新图。 */
  async function cleanupOrphanImages(minAgeMs) {
    const age = minAgeMs == null ? 60 * 60 * 1000 : minAgeMs;
    const used = new Set();
    coll('works').forEach(w => (w.images || []).forEach(id => used.add(id)));
    const keys = await getAllImageKeys();
    const now = Date.now();
    let removed = 0;
    for (const id of keys) {
      if (used.has(id)) continue;
      const rec = await getImage(id);
      if (!rec) continue;
      if (age > 0 && rec.at && now - rec.at < age) continue;
      // 直接删除，不触发云同步（清理孤儿图不需要上传新数据）
      await tx('readwrite', s => s.delete(id));
      releaseCachedURL(id);
      removed++;
    }
    return removed;
  }

  global.Store = {
    data, settings, updateSettings, all, find, add, update, remove,
    uid, saveImageFile, deleteImageFiles, getImage, putImage, imageURL, getAllImages,
    getAllImageKeys, countImages, cleanupOrphanImages, replaceData,
    storageEstimate, exportAll, exportBackupBlob, importAll, importBackupFile, clearAll,
    compressImage, dataURLtoBlob,
    persist: () => { clearTimeout(saveTimer); try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
  };
})(window);
