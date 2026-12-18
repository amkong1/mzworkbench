/* ===== 云同步：GitHub 私有仓库 =====
   数据仓库结构：
     data.json                    { app, version, updatedAt, deviceId, deviceName, data }
     images/<imageId>.jpg         作品原图（1440px）
     images/<imageId>.thumb.jpg   缩略图（400px）
   同步配置（含访问令牌）单独保存在 localStorage，不进入导出备份，也不随数据同步。 */
(function (global) {
  'use strict';

  const CFG_KEY = 'mua.workbench.sync.v1';
  const API_BASE = 'https://api.github.com';
  const API_VERSION = '2022-11-28';
  const IMG_CONCURRENCY = 4;
  const DEFAULT_CFG = {
    owner: 'amkong1',
    repo: 'mzworkbench-data',
    branch: 'main',
    token: '',
    deviceName: '',
    deviceId: '',
    autoSync: true,
    dirty: false,
    localRev: 0,
    localUpdatedAt: 0,
    lastCloudSha: '',
    lastCloudUpdatedAt: 0,
    lastSyncAt: 0,
    lastError: ''
  };

  let cfg = null;
  let pushDebounceMs = 2500;
  let changeTimer = null;
  let running = null;
  let rerun = false;

  /* ---------- 配置 ---------- */
  function guessDeviceName() {
    const ua = (global.navigator && navigator.userAgent) || '';
    if (/iPhone/i.test(ua)) return 'iPhone';
    if (/iPad/i.test(ua)) return 'iPad';
    if (/Android/i.test(ua)) return 'Android 手机';
    if (/Mac/i.test(ua)) return 'Mac';
    if (/Windows/i.test(ua)) return 'Windows 电脑';
    return '我的设备';
  }

  function loadCfg() {
    if (cfg) return cfg;
    let raw = null;
    try { raw = localStorage.getItem(CFG_KEY); } catch (e) { raw = null; }
    let parsed = {};
    if (raw) { try { parsed = JSON.parse(raw) || {}; } catch (e) { parsed = {}; } }
    cfg = Object.assign({}, DEFAULT_CFG, parsed);
    if (!cfg.deviceId) {
      cfg.deviceId = 'dev_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    }
    if (!cfg.deviceName) cfg.deviceName = guessDeviceName();
    return cfg;
  }

  function saveCfg() {
    try { localStorage.setItem(CFG_KEY, JSON.stringify(loadCfg())); } catch (e) { /* 忽略 */ }
  }

  function getConfig() { return Object.assign({}, loadCfg()); }

  function updateConfig(patch) {
    const c = loadCfg();
    patch = patch || {};
    const idChanged = ('owner' in patch && patch.owner !== c.owner) ||
      ('repo' in patch && patch.repo !== c.repo) ||
      ('branch' in patch && patch.branch !== c.branch);
    Object.assign(c, patch);
    if (idChanged) {
      c.lastCloudSha = '';
      c.lastCloudUpdatedAt = 0;
      c.lastSyncAt = 0;
      c.lastError = '';
    }
    saveCfg();
    return c;
  }

  function isConfigured(c) {
    c = c || loadCfg();
    return !!(c.owner && c.repo && c.branch && c.token);
  }

  /* ---------- 工具 ---------- */
  function encodePath(path) {
    return String(path).split('/').map(encodeURIComponent).join('/');
  }

  function b64encodeUtf8(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    const CH = 0x8000;
    for (let i = 0; i < bytes.length; i += CH) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    }
    return btoa(bin);
  }

  function b64decodeUtf8(b64) {
    const bin = atob(String(b64 || '').replace(/\s+/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => {
        const s = String(r.result || '');
        const i = s.indexOf(',');
        resolve(i > -1 ? s.slice(i + 1) : s);
      };
      r.onerror = () => reject(r.error || new Error('图片读取失败'));
      r.readAsDataURL(blob);
    });
  }

  function describeError(status, msg) {
    if (status === 401) return '访问令牌无效或已过期';
    if (status === 403) {
      return /rate limit/i.test(msg)
        ? '请求过于频繁，请稍后再试'
        : '没有权限访问（请检查令牌是否勾选了该仓库的 Contents 读写权限）';
    }
    if (status === 404) return '仓库、分支或文件不存在（请检查用户名、仓库名、分支）';
    if (status === 409) return '云端文件已被更新（版本冲突），请重试';
    if (status === 422) return '请求被拒绝' + (msg ? '：' + msg : '');
    return '请求失败（' + status + '）' + (msg ? '：' + msg : '');
  }

  function repoBase(c) {
    return '/repos/' + encodeURIComponent(c.owner) + '/' + encodeURIComponent(c.repo);
  }

  async function api(c, method, path, opts) {
    opts = opts || {};
    const headers = {
      'Authorization': 'Bearer ' + c.token,
      'Accept': opts.accept || 'application/vnd.github+json',
      'X-GitHub-Api-Version': API_VERSION
    };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetch(API_BASE + path, {
        method,
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
      });
    } catch (e) {
      const err = new Error('网络连接失败，请检查网络后重试');
      err.network = true;
      throw err;
    }
    if (!res.ok) {
      let msg = '';
      try { const j = await res.json(); msg = (j && j.message) || ''; } catch (e) { /* 忽略 */ }
      const err = new Error(describeError(res.status, msg));
      err.status = res.status;
      throw err;
    }
    return res;
  }

  /* ---------- 连接测试 ---------- */
  async function testConnection(c) {
    c = c || loadCfg();
    if (!isConfigured(c)) throw new Error('请先填写仓库信息和访问令牌');
    const repoRes = await api(c, 'GET', repoBase(c));
    const info = await repoRes.json();
    if (info && info.private === false) throw new Error('数据仓库必须是私有仓库（Private）');
    await api(c, 'GET', repoBase(c) + '/branches/' + encodeURIComponent(c.branch));
    return { ok: true };
  }

  /* ---------- 云端 data.json ---------- */
  async function readCloudData(c) {
    let res;
    try {
      res = await api(c, 'GET', repoBase(c) + '/contents/data.json?ref=' + encodeURIComponent(c.branch));
    } catch (e) {
      if (e.status === 404) return { exists: false };
      throw e;
    }
    const j = await res.json();
    let payload;
    try { payload = JSON.parse(b64decodeUtf8(j.content)); } catch (e) { throw new Error('云端 data.json 内容损坏'); }
    if (!payload || !payload.data) throw new Error('云端 data.json 格式不正确');
    return {
      exists: true,
      sha: j.sha || '',
      updatedAt: Number(payload.updatedAt) || 0,
      deviceId: payload.deviceId || '',
      deviceName: payload.deviceName || '',
      data: payload.data
    };
  }

  async function writeCloudData(c, cloud) {
    const rev = c.localRev || 0;
    const payload = {
      app: 'mua-workbench',
      version: 1,
      updatedAt: Date.now(),
      deviceId: c.deviceId,
      deviceName: c.deviceName || '',
      data: Store.data()
    };
    const body = {
      message: 'sync: ' + (c.deviceName || '设备') + ' 更新数据',
      content: b64encodeUtf8(JSON.stringify(payload)),
      branch: c.branch
    };
    if (cloud && cloud.exists) body.sha = cloud.sha;
    const res = await api(c, 'PUT', repoBase(c) + '/contents/data.json', { body });
    const j = await res.json();
    c.lastCloudSha = (j.content && j.content.sha) || '';
    c.lastCloudUpdatedAt = payload.updatedAt;
    c.localUpdatedAt = payload.updatedAt;
    // 推送期间若本机又有新改动（localRev 变了），保持“待上传”状态
    if ((c.localRev || 0) === rev) c.dirty = false;
    c.lastSyncAt = Date.now();
    c.lastError = '';
    saveCfg();
    return payload;
  }

  /* ---------- 图片文件 ---------- */
  const imgQueue = [];
  let imgActive = 0;
  function withImgSlot(fn) {
    return new Promise((resolve, reject) => {
      const run = () => {
        imgActive++;
        Promise.resolve().then(fn).then(resolve, reject).finally(() => {
          imgActive--;
          const next = imgQueue.shift();
          if (next) next();
        });
      };
      if (imgActive < IMG_CONCURRENCY) run(); else imgQueue.push(run);
    });
  }

  /* 云端 images/ 下的文件清单：path -> sha */
  async function listCloudFiles(c) {
    try {
      const res = await api(c, 'GET', repoBase(c) + '/git/trees/' + encodeURIComponent(c.branch) + '?recursive=1');
      const j = await res.json();
      const map = new Map();
      (j.tree || []).forEach(x => {
        if (x.type === 'blob' && x.path) map.set(x.path, x.sha || '');
      });
      return map;
    } catch (e) {
      if (e.status === 404 || e.status === 409) return new Map(); // 空仓库 / 无该分支
      throw e;
    }
  }

  async function putCloudFile(c, path, blob, message) {
    const content = await blobToBase64(blob);
    await api(c, 'PUT', repoBase(c) + '/contents/' + encodePath(path), {
      body: { message, content, branch: c.branch }
    });
  }

  async function deleteCloudFile(c, path, sha) {
    try {
      await api(c, 'DELETE', repoBase(c) + '/contents/' + encodePath(path), {
        body: { message: 'sync: 删除图片 ' + String(path).replace(/^images\//, ''), sha, branch: c.branch }
      });
      return true;
    } catch (e) {
      if (e.status === 404) return true;  // 已经不在了
      if (e.status === 409) return false; // 其他设备刚改过这个文件，下次同步再处理
      throw e;
    }
  }

  function cloudImageId(path) {
    if (!path || path.indexOf('images/') !== 0) return null;
    let name = path.slice('images/'.length);
    if (name.endsWith('.thumb.jpg')) name = name.slice(0, -'.thumb.jpg'.length);
    else if (name.endsWith('.jpg')) name = name.slice(0, -'.jpg'.length);
    else return null;
    return name;
  }

  function referencedImageIds() {
    const ids = new Set();
    Store.all('works').forEach(w => (w.images || []).forEach(id => ids.add(id)));
    return ids;
  }

  /* 以“当前作品引用”为准同步云端图片：
     1) 删除云端不再被任何作品引用的图片（作品被删 / 图片被移除）
     2) 上传本地有、云端缺失的被引用图片 */
  async function syncImages(c, onProgress) {
    const refIds = referencedImageIds();
    const cloudFiles = await listCloudFiles(c);
    let uploaded = 0, deleted = 0;

    const stale = [];
    cloudFiles.forEach((sha, path) => {
      const id = cloudImageId(path);
      if (id && !refIds.has(id)) stale.push({ path, sha });
    });
    for (let i = 0; i < stale.length; i++) {
      if (await deleteCloudFile(c, stale[i].path, stale[i].sha)) deleted++;
      if (onProgress) onProgress('delete', i + 1, stale.length);
      if (i % 5 === 4) await new Promise(r => setTimeout(r, 0));
    }

    const ids = Array.from(refIds);
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const rec = await Store.getImage(id);
      if (rec) {
        for (const part of [['full', id + '.jpg'], ['thumb', id + '.thumb.jpg']]) {
          const blob = rec[part[0]];
          const path = 'images/' + part[1];
          if (!blob || !blob.size || cloudFiles.has(path)) continue;
          try {
            await putCloudFile(c, path, blob, 'sync: 上传图片 ' + part[1]);
            cloudFiles.set(path, '');
            uploaded++;
          } catch (e) {
            // 另一台设备同时上传了同一张图时会返回 422，忽略即可
            if (e.status !== 422) throw e;
          }
        }
      }
      if (onProgress) onProgress('upload', i + 1, ids.length);
      if (i % 3 === 2) await new Promise(r => setTimeout(r, 0));
    }
    return { uploaded, deleted };
  }

  function imgProgressText(stage, d, t) {
    return stage === 'delete'
      ? '正在删除云端图片 ' + d + ' / ' + t + '…'
      : '正在上传图片 ' + d + ' / ' + t + '…';
  }

  async function fetchCloudBlob(c, path) {
    try {
      const res = await api(c, 'GET', repoBase(c) + '/contents/' + encodePath(path) +
        '?ref=' + encodeURIComponent(c.branch), { accept: 'application/vnd.github.raw+json' });
      return await res.blob();
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }

  /* 按需拉取单张图片并写入本地 IndexedDB（同一 id 只跑一个任务） */
  const imgInflight = new Map(); // id -> { promise, full }
  const imgFailAt = new Map();   // `${id}:${mode}` -> 失败时间，30 秒内不重试

  function ensureImage(id, onlyThumb) {
    const needFull = !onlyThumb;
    const cur = imgInflight.get(id);
    if (cur) {
      if (cur.full || !needFull) return cur.promise;
      return cur.promise.then(() => ensureImage(id, false), () => ensureImage(id, false));
    }
    const failKey = id + (needFull ? ':f' : ':t');
    const failed = imgFailAt.get(failKey);
    if (failed && Date.now() - failed < 30000) return Promise.resolve(false);

    const task = (async () => {
      const c = loadCfg();
      if (!isConfigured(c)) return false;
      const rec = await Store.getImage(id);
      const hasFull = !!(rec && rec.full && rec.full.size);
      const hasThumb = !!(rec && rec.thumb && rec.thumb.size);

      if (!needFull) {
        if (hasThumb) return true;
        const thumb = await withImgSlot(() => fetchCloudBlob(c, 'images/' + id + '.thumb.jpg'));
        if (!thumb) { imgFailAt.set(failKey, Date.now()); return false; }
        await Store.putImage(id, hasFull ? rec.full : new Blob([]), thumb);
        imgFailAt.delete(failKey);
        return true;
      }

      if (hasFull && hasThumb) return true;
      let full = hasFull ? rec.full : null;
      let thumb = hasThumb ? rec.thumb : null;
      if (!full) full = await withImgSlot(() => fetchCloudBlob(c, 'images/' + id + '.jpg'));
      if (!thumb) thumb = await withImgSlot(() => fetchCloudBlob(c, 'images/' + id + '.thumb.jpg'));
      if (!full && !thumb) { imgFailAt.set(failKey, Date.now()); return false; }
      if (!full) full = thumb;
      if (!thumb) thumb = full;
      await Store.putImage(id, full, thumb);
      imgFailAt.delete(failKey);
      return true;
    })();

    const entry = { promise: task, full: needFull };
    imgInflight.set(id, entry);
    task.then(() => {
      if (imgInflight.get(id) === entry) imgInflight.delete(id);
    }, () => {
      imgFailAt.set(failKey, Date.now());
      if (imgInflight.get(id) === entry) imgInflight.delete(id);
    });
    return task;
  }

  async function ensureReferencedImages(c, onProgress) {
    const ids = new Set();
    Store.all('works').forEach(w => (w.images || []).forEach(id => ids.add(id)));
    const local = new Set(await Store.getAllImageKeys());
    const missing = Array.from(ids).filter(id => !local.has(id));
    for (let i = 0; i < missing.length; i++) {
      try { await ensureImage(missing[i]); } catch (e) { if (e.network) throw e; }
      if (onProgress) onProgress(i + 1, missing.length);
      if (i % 3 === 2) await new Promise(r => setTimeout(r, 0));
    }
    return missing.length;
  }

  /* ---------- 决策与同步 ---------- */
  function decide(c, cloud) {
    if (!cloud.exists) return 'push';          // 云端还没有 data.json
    const cloudChanged = cloud.sha !== c.lastCloudSha;
    if (!cloudChanged) return c.dirty ? 'push' : 'none';
    if (!c.dirty) return 'pull';               // 只有云端变了
    return 'conflict';                         // 两边都变了
  }

  function applyPull(c, cloud) {
    Store.replaceData(cloud.data);
    c.lastCloudSha = cloud.sha;
    c.lastCloudUpdatedAt = cloud.updatedAt;
    c.localUpdatedAt = cloud.updatedAt;
    c.dirty = false;
    c.lastSyncAt = Date.now();
    c.lastError = '';
    saveCfg();
  }

  function askConflict(cloud, c) {
    return new Promise(resolve => {
      let picked = null;
      const when = ms => ms ? new Date(ms).toLocaleString('zh-CN', { hour12: false }) : '未知时间';
      const wrap = document.createElement('div');
      wrap.innerHTML =
        '<div style="font-size:13.5px;color:var(--text-2);line-height:1.7">' +
          '本机和云端都有尚未同步的修改，需要你选择保留哪一份：' +
          '<div style="margin-top:10px;padding:10px;background:var(--surface-2);border-radius:10px">' +
            '<b>云端版本</b>：' + UI.esc(when(cloud.updatedAt)) + ' 修改' +
            (cloud.deviceName ? '（' + UI.esc(cloud.deviceName) + '）' : '') +
          '</div>' +
          '<div style="margin-top:8px;padding:10px;background:var(--surface-2);border-radius:10px">' +
            '<b>本机版本</b>：' + UI.esc(when(c.localUpdatedAt)) + ' 修改（' + UI.esc(c.deviceName || '本机') + '）' +
          '</div>' +
        '</div>' +
        '<div class="btn-row" style="margin-top:14px">' +
          '<button class="btn" style="flex:1" data-pick="local">保留本机，覆盖云端</button>' +
          '<button class="btn primary" style="flex:1" data-pick="cloud">保留云端，覆盖本机</button>' +
        '</div>';
      const sheet = UI.openSheet({
        title: '同步冲突',
        content: wrap,
        footer: false,
        onClose: () => { if (!picked) resolve(null); }
      });
      wrap.querySelectorAll('[data-pick]').forEach(b => {
        b.onclick = () => {
          picked = b.dataset.pick;
          sheet.close();
          resolve(picked);
        };
      });
    });
  }

  async function doSync(opts) {
    opts = opts || {};
    const c = loadCfg();
    if (!isConfigured(c)) throw new Error('请先完成云同步设置');
    setStatus('正在同步…');
    try {
      const cloud = await readCloudData(c);
      const action = decide(c, cloud);
      let result = action;
      if (action === 'conflict') {
        const choice = await askConflict(cloud, c);
        if (choice === 'cloud') {
          applyPull(c, cloud);
          result = 'pull';
        } else if (choice === 'local') {
          await writeCloudData(c, cloud);
          await syncImages(c, (stage, d, t) => setStatus(imgProgressText(stage, d, t)));
          result = 'push';
        } else {
          setStatus('已取消同步');
          updateStatusUI();
          return { action: 'cancel' };
        }
      } else if (action === 'pull') {
        applyPull(c, cloud);
      } else if (action === 'push') {
        await writeCloudData(c, cloud);
        await syncImages(c, (stage, d, t) => setStatus(imgProgressText(stage, d, t)));
      } else {
        await syncImages(c); // 数据没变，但可能有图片增删待处理
      }
      c.lastSyncAt = Date.now();
      c.lastError = '';
      saveCfg();
      if (result === 'pull' || result === 'push') {
        if (global.App && typeof App.refresh === 'function') { try { App.refresh(); } catch (e) { /* 忽略 */ } }
      }
      updateStatusUI();
      if (!opts.silent && UI && UI.toast) {
        UI.toast(result === 'pull' ? '已从云端更新' : result === 'push' ? '已同步到云端' : '已是最新');
      }
      return { action: result };
    } catch (e) {
      c.lastError = e.message || '同步失败';
      saveCfg();
      updateStatusUI();
      if (!opts.silent && UI && UI.toast) UI.toast('同步失败：' + c.lastError);
      throw e;
    }
  }

  function syncNow(opts) {
    if (running) { rerun = true; return running; }
    running = doSync(opts).finally(() => {
      running = null;
      if (rerun) {
        rerun = false;
        const c = loadCfg();
        if (c.dirty && c.autoSync && isConfigured(c)) onLocalChange();
      }
    });
    return running;
  }

  async function uploadAll() {
    const c = loadCfg();
    if (!isConfigured(c)) throw new Error('请先完成云同步设置');
    setStatus('正在上传…');
    try {
      const cloud = await readCloudData(c);
      await writeCloudData(c, cloud);
      await syncImages(c, (stage, d, t) => setStatus(imgProgressText(stage, d, t)));
      c.lastSyncAt = Date.now();
      c.lastError = '';
      saveCfg();
      updateStatusUI();
      if (UI && UI.toast) UI.toast('已上传到云端');
      return { ok: true };
    } catch (e) {
      c.lastError = e.message || '上传失败';
      saveCfg();
      updateStatusUI();
      if (UI && UI.toast) UI.toast('上传失败：' + c.lastError);
      throw e;
    }
  }

  async function downloadAll() {
    const c = loadCfg();
    if (!isConfigured(c)) throw new Error('请先完成云同步设置');
    setStatus('正在下载…');
    try {
      const cloud = await readCloudData(c);
      if (!cloud.exists) throw new Error('云端还没有数据，请先在已有数据的设备上点“上传到云端”');
      applyPull(c, cloud);
      const total = await ensureReferencedImages(c, (d, t) => setStatus('正在下载图片 ' + d + ' / ' + t + '…'));
      updateStatusUI();
      if (global.App && typeof App.refresh === 'function') { try { global.App.refresh(); } catch (e) { /* 忽略 */ } }
      if (UI && UI.toast) UI.toast('已从云端下载' + (total ? '（' + total + ' 张图片）' : ''));
      return { ok: true, images: total };
    } catch (e) {
      c.lastError = e.message || '下载失败';
      saveCfg();
      updateStatusUI();
      if (UI && UI.toast) UI.toast('下载失败：' + c.lastError);
      throw e;
    }
  }

  /* ---------- 自动同步钩子 ---------- */
  function onLocalChange() {
    const c = loadCfg();
    c.dirty = true;
    c.localRev = (c.localRev || 0) + 1;
    c.localUpdatedAt = Date.now();
    saveCfg();
    if (!c.autoSync || !isConfigured(c)) return;
    clearTimeout(changeTimer);
    changeTimer = setTimeout(() => {
      changeTimer = null;
      syncNow({ silent: true }).catch(() => {});
    }, pushDebounceMs);
  }

  function onLocalClear() {
    clearTimeout(changeTimer);
    changeTimer = null;
    const c = loadCfg();
    c.dirty = false;
    saveCfg();
  }

  function onAppStart() {
    const c = loadCfg();
    if (!isConfigured(c) || !c.autoSync) return;
    syncNow({ silent: true }).catch(() => {});
  }

  /* ---------- 设置页界面 ---------- */
  function setStatus(text) {
    const el = document.getElementById('sync-info');
    if (el) el.textContent = text;
  }

  function statusText() {
    const c = loadCfg();
    if (!isConfigured(c)) return '未配置（填写下方信息后点“保存并测试连接”）';
    const parts = ['已配置 ' + c.owner + '/' + c.repo + '（分支 ' + c.branch + '）'];
    parts.push(c.lastSyncAt ? '上次同步 ' + new Date(c.lastSyncAt).toLocaleString('zh-CN', { hour12: false }) : '尚未同步');
    if (c.dirty) parts.push('有本机改动待上传');
    if (c.lastError) parts.push('错误：' + c.lastError);
    return parts.join(' · ');
  }

  function updateStatusUI() { setStatus(statusText()); }

  function renderUI(host) {
    if (!host) return;
    const c = loadCfg();
    host.innerHTML =
      '<div class="row">' +
        '<div class="grow"><div class="t">同步状态</div>' +
          '<div class="s" id="sync-info">' + UI.esc(statusText()) + '</div></div>' +
        '<button class="btn sm" id="sync-now">立即同步</button>' +
      '</div>' +
      '<div class="row">' +
        '<div class="grow"><div class="t">自动同步</div>' +
          '<div class="s">改动后自动上传，打开应用时自动拉取</div></div>' +
        '<div class="segmented" id="sync-auto-seg" style="flex:0 0 auto">' +
          '<button data-auto="1"' + (c.autoSync ? ' aria-pressed="true"' : ' aria-pressed="false"') + '>开</button>' +
          '<button data-auto="0"' + (!c.autoSync ? ' aria-pressed="true"' : ' aria-pressed="false"') + '>关</button>' +
        '</div>' +
      '</div>' +
      '<div style="margin-top:8px">' +
        UI.field('设备名称', '<input class="input" id="sync-device" maxlength="16" value="' + UI.esc(c.deviceName || '') + '" placeholder="如：我的手机">') +
        '<div class="row-2">' +
          UI.field('GitHub 用户名', '<input class="input" id="sync-owner" value="' + UI.esc(c.owner || '') + '" autocapitalize="off" autocorrect="off" spellcheck="false">') +
          UI.field('数据仓库名', '<input class="input" id="sync-repo" value="' + UI.esc(c.repo || '') + '" autocapitalize="off" autocorrect="off" spellcheck="false">') +
        '</div>' +
        '<div class="row-2">' +
          UI.field('分支', '<input class="input" id="sync-branch" value="' + UI.esc(c.branch || '') + '" autocapitalize="off" autocorrect="off" spellcheck="false">') +
          UI.field('访问令牌', '<input class="input" id="sync-token" type="password" autocomplete="new-password" placeholder="' + (c.token ? '已保存，留空则不修改' : 'github_pat_…') + '">') +
        '</div>' +
      '</div>' +
      '<div class="btn-row" style="margin-top:10px">' +
        '<button class="btn block" id="sync-test">保存并测试连接</button>' +
      '</div>' +
      '<div class="btn-row" style="margin-top:8px">' +
        '<button class="btn" style="flex:1" id="sync-upload">上传到云端</button>' +
        '<button class="btn" style="flex:1" id="sync-download">从云端下载</button>' +
      '</div>' +
      '<div style="font-size:11.5px;color:var(--text-3);margin-top:8px;line-height:1.6">' +
        '首次使用：已有数据的设备先点“上传到云端”，其他设备再点“从云端下载”。删除作品或在编辑作品时移除图片，云端对应图片也会一并删除。访问令牌只保存在本机浏览器，不会进入导出备份；如令牌设置了有效期，到期后重新生成并在此填入即可。</div>';

    function readForm() {
      const val = sel => { const el = host.querySelector(sel); return el ? el.value.trim() : ''; };
      const cur = loadCfg();
      const patch = {
        deviceName: val('#sync-device') || cur.deviceName,
        owner: val('#sync-owner') || cur.owner,
        repo: val('#sync-repo') || cur.repo,
        branch: val('#sync-branch') || cur.branch
      };
      const tk = val('#sync-token');
      if (tk) patch.token = tk;
      return patch;
    }
    function saveForm() {
      const c2 = updateConfig(readForm());
      const tk = host.querySelector('#sync-token');
      if (tk) tk.value = '';
      return c2;
    }
    function rerender() { if (host.isConnected) renderUI(host); }

    host.querySelector('#sync-test').onclick = async () => {
      const c2 = saveForm();
      if (!isConfigured(c2)) { UI.toast('请填写完整的仓库信息和访问令牌'); rerender(); return; }
      UI.toast('正在测试连接…');
      try {
        await testConnection(c2);
        c2.lastError = '';
        saveCfg();
        UI.toast('连接成功');
      } catch (e) {
        c2.lastError = e.message;
        saveCfg();
        UI.toast('连接失败：' + e.message);
      }
      rerender();
    };

    host.querySelector('#sync-now').onclick = async () => {
      const c2 = saveForm();
      if (!isConfigured(c2)) { UI.toast('请先完成云同步设置'); rerender(); return; }
      try { await syncNow(); } catch (e) { /* 错误已提示 */ }
      rerender();
    };

    host.querySelector('#sync-upload').onclick = async () => {
      const c2 = saveForm();
      if (!isConfigured(c2)) { UI.toast('请先完成云同步设置'); rerender(); return; }
      const yes = await UI.confirmDialog({
        title: '上传到云端',
        message: '将用本机数据覆盖云端仓库里的数据，其他设备下次同步时会拉取这份新数据。确定上传？',
        okText: '上传'
      });
      if (!yes) { rerender(); return; }
      try { await uploadAll(); } catch (e) { /* 错误已提示 */ }
      rerender();
    };

    host.querySelector('#sync-download').onclick = async () => {
      const c2 = saveForm();
      if (!isConfigured(c2)) { UI.toast('请先完成云同步设置'); rerender(); return; }
      const yes = await UI.confirmDialog({
        title: '从云端下载',
        message: '将用云端数据覆盖本机上的全部数据（档期、收支、作品、收藏），确定下载？',
        okText: '下载'
      });
      if (!yes) { rerender(); return; }
      try { await downloadAll(); } catch (e) { /* 错误已提示 */ }
      rerender();
    };

    host.querySelectorAll('#sync-auto-seg button').forEach(b => {
      b.onclick = () => {
        const patch = readForm();
        patch.autoSync = b.dataset.auto === '1';
        updateConfig(patch);
        const tk = host.querySelector('#sync-token');
        if (tk) tk.value = '';
        UI.toast(patch.autoSync ? '已开启自动同步' : '已关闭自动同步');
        rerender();
      };
    });
  }

  /* 回到前台时补一次同步（拉取其他设备的新数据 / 推送还没传上去的改动） */
  if (global.document && global.document.addEventListener) {
    global.document.addEventListener('visibilitychange', () => {
      if (global.document.hidden) return;
      const c = loadCfg();
      if (!isConfigured(c) || !c.autoSync || running) return;
      clearTimeout(changeTimer);
      changeTimer = null;
      syncNow({ silent: true }).catch(() => {});
    });
  }

  global.Sync = {
    getConfig, updateConfig, isConfigured, testConnection,
    syncNow, uploadAll, downloadAll, ensureImage,
    onLocalChange, onLocalClear, onAppStart,
    renderUI, statusText,
    _decide: decide,
    _setDebounce: ms => { pushDebounceMs = ms; },
    _reset: () => {
      clearTimeout(changeTimer);
      changeTimer = null;
      try { localStorage.removeItem(CFG_KEY); } catch (e) { /* 忽略 */ }
      cfg = null;
    }
  };
})(window);
