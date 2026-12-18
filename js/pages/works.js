/* 作品集 */
(function (global) {
  'use strict';
  const P = global.Pages = global.Pages || {};
  let cat = 'all';
  let galleryIO = null;
  const PAGE_SIZE = 40;

  async function coverFor(w) {
    const first = (w.images || [])[0];
    if (!first) return null;
    return Store.imageURL(first, true);
  }

  function worksOf() {
    const list = Store.all('works')
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    return cat === 'all' ? list : list.filter(w => (w.category || '') === cat);
  }

  /* ---------- 表单 ---------- */
  function openForm(work) {
    const s = Store.settings();
    const isEdit = !!(work && work.id);
    const w = work || {
      title: '', category: s.workCategories[0], date: UI.todayStr(), note: '',
      images: []
    };
    let images = (w.images || []).slice();
    const origImages = images.slice();
    let pending = []; // { file, url } 新选择的 File

    const wrap = document.createElement('div');
    wrap.innerHTML =
      UI.field('作品名称', '<input class="input" id="w-title" maxlength="30" placeholder="如：中式新娘跟妆" value="' +
        UI.esc(w.title) + '">') +
      '<div class="row-2">' +
        UI.field('分类', '<select class="select" id="w-cat">' +
          UI.optionsHTML(s.workCategories, w.category) + '</select>') +
        UI.field('日期', '<input class="input" type="date" id="w-date" value="' + (w.date || UI.todayStr()) + '">') +
      '</div>' +
      UI.field('图片', '<div class="upload-box" id="w-upload">＋ 点击添加照片（可多选）</div>' +
        '<input type="file" id="w-file" accept="image/*" multiple hidden>' +
        '<div class="thumbs" id="w-thumbs"></div>') +
      UI.field('备注', '<textarea class="textarea" id="w-note" maxlength="300" placeholder="用到的产品、拍摄思路…">' +
        UI.esc(w.note || '') + '</textarea>');

    const thumbs = wrap.querySelector('#w-thumbs');
    const fileInput = wrap.querySelector('#w-file');

    async function paintThumbs() {
      thumbs.innerHTML = '';
      for (const id of images) {
        const u = await Store.imageURL(id, true);
        const box = document.createElement('div');
        box.className = 'th';
        box.innerHTML = (u ? '<img src="' + u + '" alt="">' : '') +
          '<button type="button" aria-label="移除">×</button>';
        box.querySelector('button').onclick = () => {
          images = images.filter(x => x !== id);
          paintThumbs();
        };
        thumbs.appendChild(box);
      }
      pending.forEach(p => {
        const box = document.createElement('div');
        box.className = 'th';
        box.innerHTML = '<img src="' + p.url + '" alt="">' +
          '<button type="button" aria-label="移除">×</button>';
        box.querySelector('button').onclick = () => {
          const i = pending.indexOf(p);
          if (i > -1) pending.splice(i, 1);
          URL.revokeObjectURL(p.url);
          paintThumbs();
        };
        thumbs.appendChild(box);
      });
      if (images.length + pending.length) {
        thumbs.insertAdjacentHTML('beforeend',
          '<div style="align-self:center;font-size:11.5px;color:var(--text-3);padding-left:4px">共 ' +
          (images.length + pending.length) + ' 张</div>');
      }
    }
    paintThumbs();

    wrap.querySelector('#w-upload').onclick = () => fileInput.click();
    fileInput.onchange = () => {
      const files = Array.from(fileInput.files || []).slice(0, 9);
      files.forEach(f => pending.push({ file: f, url: URL.createObjectURL(f) }));
      fileInput.value = '';
      paintThumbs();
    };

    UI.openSheet({
      title: isEdit ? '编辑作品' : '新增作品',
      content: wrap,
      okText: '保存',
      onClose: () => {
        pending.forEach(p => URL.revokeObjectURL(p.url));
        pending = [];
      },
      onOk: async ({ close, body, sheet }) => {
        const title = UI.val(body, '#w-title');
        if (!title) { UI.toast('请填写作品名称'); return false; }
        const ok = sheet.querySelector('.sheet-foot .btn.primary');
        if (ok) { ok.disabled = true; ok.textContent = '保存中…'; }
        try {
          const newIds = [];
          for (const p of pending.slice()) {
            newIds.push(await Store.saveImageFile(p.file));
          }
          const payload = {
            title,
            category: UI.val(body, '#w-cat'),
            date: UI.val(body, '#w-date') || UI.todayStr(),
            note: UI.val(body, '#w-note'),
            images: images.concat(newIds)
          };
          if (isEdit) Store.update('works', w.id, payload);
          else Store.add('works', payload);
          // 编辑时被移除的旧图，保存后真正从 IndexedDB 删掉，避免孤儿图片占空间
          const removed = origImages.filter(id => images.indexOf(id) === -1);
          if (removed.length) {
            try { await Store.deleteImageFiles(removed); } catch (e) { /* 下次启动会自动清理 */ }
          }
          UI.toast(isEdit ? '已保存' : '作品已添加');
          global.App.refresh();
        } catch (e) {
          console.error(e);
          UI.toast('保存失败：' + (e.message || '请检查存储空间'));
          if (ok) { ok.disabled = false; ok.textContent = '保存'; }
          return false;
        }
        return true;
      }
    });
  }

  /* ---------- 查看器 ---------- */
  async function openViewer(work, startIndex) {
    const urls = [];
    for (const id of (work.images || [])) {
      const u = await Store.imageURL(id, false);
      if (u) urls.push(u);
    }
    if (!urls.length) { UI.toast('这张作品还没有图片'); return; }
    let idx = Math.max(0, Math.min(startIndex || 0, urls.length - 1));

    const box = document.createElement('div');
    box.className = 'viewer';
    box.innerHTML =
      '<div class="viewer-bar">' +
        '<span class="viewer-title">' + UI.esc(work.title || '') + '</span>' +
        '<button class="icon-btn" style="border:0;background:rgba(255,255,255,.12);color:#fff" aria-label="关闭">✕</button>' +
      '</div>' +
      '<div class="viewer-body"><img alt="作品图片"></div>' +
      (urls.length > 1 ? '<button class="viewer-nav prev" aria-label="上一张">‹</button>' +
        '<button class="viewer-nav next" aria-label="下一张">›</button>' : '') +
      '<div class="viewer-foot"></div>';
    document.body.appendChild(box);
    const img = box.querySelector('img');
    const foot = box.querySelector('.viewer-foot');

    function paint() {
      img.src = urls[idx];
      foot.textContent = (idx + 1) + ' / ' + urls.length +
        (work.note ? '　·　' + work.note : '');
    }
    paint();

    function move(delta) {
      idx = (idx + delta + urls.length) % urls.length;
      paint();
    }
    const close = () => box.remove();
    box.querySelector('.viewer-bar button').onclick = close;
    const prev = box.querySelector('.viewer-nav.prev');
    const next = box.querySelector('.viewer-nav.next');
    if (prev) prev.onclick = () => move(-1);
    if (next) next.onclick = () => move(1);

    // 手势滑动
    let sx = 0, sy = 0;
    box.addEventListener('touchstart', e => {
      sx = e.touches[0].clientX; sy = e.touches[0].clientY;
    }, { passive: true });
    box.addEventListener('touchend', e => {
      const dx = e.changedTouches[0].clientX - sx;
      const dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) move(dx < 0 ? 1 : -1);
      else if (dy > 90) close();
    }, { passive: true });

    document.addEventListener('keydown', function onKey(e) {
      if (!document.body.contains(box)) {
        document.removeEventListener('keydown', onKey);
        return;
      }
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowRight') move(1);
      if (e.key === 'ArrowLeft') move(-1);
    });
  }

  /* ---------- 页面 ---------- */
  P.works = {
    fab: { label: '新增作品', onClick: () => openForm(null) },
    render(view) {
      const s = Store.settings();
      const all = Store.all('works');
      const cats = ['all'].concat(s.workCategories.filter(c =>
        all.some(w => w.category === c) || true));

      view.innerHTML =
        '<div class="hero">' +
          '<div class="hero-txt"><h1>作品集</h1><p>已收录 ' + all.length + ' 组作品</p></div>' +
          '<div class="hero-actions">' +
            '<button class="icon-btn" id="w-new" aria-label="新增作品">＋</button>' +
          '</div>' +
        '</div>' +
        '<div class="chips" id="w-cats">' +
          cats.map(c => '<button class="chip' + (cat === c ? ' active' : '') +
            '" data-c="' + UI.esc(c) + '">' + (c === 'all' ? '全部' : UI.esc(c)) + '</button>').join('') +
        '</div>' +
        '<div id="w-gallery"></div>';

      view.querySelector('#w-new').onclick = () => openForm(null);
      view.querySelectorAll('[data-c]').forEach(b => {
        b.onclick = () => { cat = b.dataset.c; P.works.render(view); };
      });

      const host = view.querySelector('#w-gallery');
      const list = worksOf();
      if (!list.length) {
        host.innerHTML = '<div class="card"><div class="empty"><span class="ico">◫</span>' +
          '还没有作品<br><button class="btn sm primary" style="margin-top:10px" id="w-add2">添加第一组</button>' +
          '</div></div>';
        host.querySelector('#w-add2').onclick = () => openForm(null);
        return;
      }

      host.innerHTML = '<div class="gallery" id="g-grid"></div>' +
        '<button class="btn block" id="g-more" style="margin-top:12px">加载更多</button>';
      const grid = host.querySelector('#g-grid');
      const more = host.querySelector('#g-more');
      let shown = 0;

      if (galleryIO) { galleryIO.disconnect(); galleryIO = null; }

      function appendBatch() {
        const next = list.slice(shown, shown + PAGE_SIZE);
        shown += next.length;
        next.forEach(w => {
          const item = document.createElement('div');
          item.className = 'gitem';
          item.innerHTML = '<div style="width:100%;height:100%;display:grid;place-items:center;' +
            'color:var(--text-3);font-size:22px">◫</div>' +
            '<div class="cap">' + UI.esc(w.title || '') + '</div>' +
            ((w.images || []).length > 1 ? '<span class="cnt">' + w.images.length + ' 张</span>' : '');
          item.onclick = () => openDetail(w);
          grid.appendChild(item);
          coverFor(w).then(u => {
            if (!u) return;
            const ph = item.firstElementChild;
            if (ph) {
              ph.outerHTML = '<img src="' + u + '" alt="' + UI.esc(w.title || '') + '">';
            }
          });
        });
        if (shown >= list.length) {
          if (more.parentNode) more.remove();
          if (galleryIO) { galleryIO.disconnect(); galleryIO = null; }
        }
      }

      more.onclick = appendBatch;
      appendBatch();
      if (more.parentNode && 'IntersectionObserver' in global) {
        galleryIO = new IntersectionObserver(entries => {
          if (entries.some(e => e.isIntersecting)) appendBatch();
        }, { rootMargin: '300px' });
        galleryIO.observe(more);
      }
    }
  };

  function openDetail(w) {
    const wrap = document.createElement('div');
    wrap.innerHTML =
      '<div style="display:flex;gap:14px">' +
        '<div id="d-cover" style="width:96px;height:120px;border-radius:12px;overflow:hidden;' +
          'background:var(--surface-2);flex:0 0 auto"></div>' +
        '<div style="min-width:0">' +
          '<div style="font-size:16px;font-weight:600;line-height:1.4">' + UI.esc(w.title || '') + '</div>' +
          '<div style="font-size:12.5px;color:var(--text-3);margin-top:6px">' +
            UI.esc(w.category || '未分类') + ' · ' + UI.esc(w.date || '') + '</div>' +
          '<div style="font-size:12.5px;color:var(--text-3);margin-top:2px">' +
            (w.images || []).length + ' 张图片</div>' +
        '</div>' +
      '</div>' +
      (w.note ? '<div style="margin-top:12px;padding:10px;background:var(--surface-2);border-radius:10px;' +
        'font-size:13px;color:var(--text-2);white-space:pre-wrap">' + UI.esc(w.note) + '</div>' : '') +
      '<div class="btn-row" style="margin-top:14px">' +
        '<button class="btn primary" style="flex:1" data-x="view">查看图片</button>' +
        '<button class="btn" style="flex:1" data-x="edit">编辑</button>' +
        '<button class="btn danger" data-x="del">删除</button>' +
      '</div>';

    coverFor(w).then(async u => {
      if (!u) return;
      const box = wrap.querySelector('#d-cover');
      if (box) box.innerHTML = '<img src="' + u + '" alt="" style="width:100%;height:100%;object-fit:cover">';
    });

    const sheet = UI.openSheet({ title: '作品详情', content: wrap, footer: false });
    wrap.querySelector('[data-x="view"]').onclick = () => { sheet.close(); setTimeout(() => openViewer(w, 0), 180); };
    wrap.querySelector('[data-x="edit"]').onclick = () => { sheet.close(); openForm(w); };
    wrap.querySelector('[data-x="del"]').onclick = async () => {
      const ok = await UI.confirmDialog({
        title: '删除作品', message: '将同时删除该作品的图片，不可恢复。',
        okText: '删除', danger: true
      });
      if (!ok) return;
      await Store.deleteImageFiles(w.images || []);
      Store.remove('works', w.id);
      sheet.close();
      UI.toast('已删除');
      global.App.refresh();
    };
  }

  global.Works = { openForm };
})(window);
