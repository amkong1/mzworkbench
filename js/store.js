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

  async function deleteImage(id) {
    await tx('readwrite', s => s.delete(id));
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
    return id;
  }

  async function deleteImageFiles(ids) {
    for (const id of ids) {
      try { await deleteImage(id); } catch (e) { /* 忽略 */ }
    }
  }

  /* 对象 URL 缓存 */
  const urlCache = new Map();
  async function imageURL(id, thumb) {
    const key = id + (thumb ? ':t' : ':f');
    if (urlCache.has(key)) return urlCache.get(key);
    const rec = await getImage(id);
    if (!rec) return null;
    const blob = (thumb && rec.thumb) ? rec.thumb : rec.full;
    const u = URL.createObjectURL(blob);
    urlCache.set(key, u);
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

  async function importAll(payload) {
    if (!payload || payload.app !== 'mua-workbench' || !payload.data) {
      throw new Error('文件格式不匹配');
    }
    const incoming = payload.data;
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
    await clearImages();
    urlCache.forEach(u => URL.revokeObjectURL(u));
    urlCache.clear();
    // 分批写入图片
    const imgs = payload.images || [];
    for (let i = 0; i < imgs.length; i += 20) {
      const batch = imgs.slice(i, i + 20);
      for (const im of batch) {
        if (!im || !im.id) continue;
        const full = im.full ? dataURLtoBlob(im.full) : new Blob([]);
        const thumb = im.thumb ? dataURLtoBlob(im.thumb) : full;
        await putImage(im.id, full, thumb);
      }
      await new Promise(r => setTimeout(r, 0));
    }
    return true;
  }

  function clearAll() {
    state = clone(DEFAULTS);
    try { localStorage.removeItem(KEY); } catch (e) {}
    urlCache.forEach(u => URL.revokeObjectURL(u));
    urlCache.clear();
    persist();
  }

  global.Store = {
    data, settings, updateSettings, all, find, add, update, remove,
    uid, saveImageFile, deleteImageFiles, getImage, imageURL, getAllImages,
    storageEstimate, exportAll, importAll, clearAll, compressImage, dataURLtoBlob,
    persist: () => { clearTimeout(saveTimer); try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
  };
})(window);
