/* 灵感收藏（小红书 / 抖音等外链） */
(function (global) {
  'use strict';
  const P = global.Pages = global.Pages || {};
  let platformFilter = 'all';

  const PLATFORMS = [
    { key: 'xhs', name: '小红书', ico: '书', match: /xiaohongshu\.com|xhslink\.com/i },
    { key: 'dy', name: '抖音', ico: '♪', match: /douyin\.com|iesdouyin\.com/i },
    { key: 'other', name: '其他', ico: '🔗', match: /.*/ }
  ];

  function detectPlatform(url) {
    for (const p of PLATFORMS) {
      if (p.key !== 'other' && p.match.test(url)) return p.key;
    }
    return 'other';
  }

  function platformMeta(key) {
    return PLATFORMS.find(p => p.key === key) || PLATFORMS[2];
  }

  function extractURL(text) {
    if (!text) return '';
    const m = String(text).match(/https?:\/\/[^\s，,、）)】\]"']+/);
    return m ? m[0] : '';
  }

  function domainOf(url) {
    try { return new URL(url).hostname.replace(/^www\./, ''); }
    catch (e) { return url.slice(0, 28); }
  }

  function openForm(link) {
    const isEdit = !!(link && link.id);
    const l = link || { title: '', url: '', platform: 'xhs', note: '' };

    const wrap = document.createElement('div');
    wrap.innerHTML =
      UI.field('链接地址', '<input class="input" id="l-url" inputmode="url" placeholder="粘贴小红书 / 抖音分享链接" value="' +
        UI.esc(l.url) + '">' +
        '<div style="font-size:11.5px;color:var(--text-3);margin-top:6px">' +
        '支持直接粘贴 App 的整段分享文案，会自动提取链接</div>') +
      UI.field('标题', '<input class="input" id="l-title" maxlength="60" placeholder="如：中式眼妆教程" value="' +
        UI.esc(l.title) + '">') +
      UI.field('平台', '<select class="select" id="l-platform">' +
        PLATFORMS.map(p => '<option value="' + p.key + '"' +
          (p.key === l.platform ? ' selected' : '') + '>' + p.name + '</option>').join('') +
        '</select>') +
      UI.field('备注', '<textarea class="textarea" id="l-note" maxlength="200" placeholder="选填：为什么收藏它">' +
        UI.esc(l.note || '') + '</textarea>');

    // 粘贴时自动提取
    const urlInput = wrap.querySelector('#l-url');
    urlInput.addEventListener('input', () => {
      const raw = urlInput.value;
      if (/https?:\/\//.test(raw) && /\s/.test(raw)) {
        const u = extractURL(raw);
        if (u) urlInput.value = u;
      }
    });
    urlInput.addEventListener('change', () => {
      const u = extractURL(urlInput.value) || urlInput.value.trim();
      if (!u) return;
      urlInput.value = u;
      const p = detectPlatform(u);
      const sel = wrap.querySelector('#l-platform');
      if (sel && (!l.id || p !== 'other')) sel.value = p;
    });

    UI.openSheet({
      title: isEdit ? '编辑收藏' : '收藏链接',
      content: wrap,
      okText: '保存',
      onOk: ({ body }) => {
        let url = UI.val(body, '#l-url');
        url = extractURL(url) || url;
        if (!url) { UI.toast('请填写链接'); return false; }
        if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
        const payload = {
          url,
          title: UI.val(body, '#l-title') || domainOf(url),
          platform: UI.val(body, '#l-platform'),
          note: UI.val(body, '#l-note')
        };
        if (isEdit) Store.update('links', l.id, payload);
        else Store.add('links', payload);
        UI.toast(isEdit ? '已保存' : '已收藏');
        global.App.refresh();
      }
    });
  }

  function linkRow(l) {
    const meta = platformMeta(l.platform);
    return '<div class="link-item" data-link="' + l.id + '">' +
      '<div class="link-ico ' + meta.key + '">' + meta.ico + '</div>' +
      '<div class="link-main">' +
        '<div class="t">' + UI.esc(l.title || domainOf(l.url)) + '</div>' +
        '<div class="s">' + meta.name + ' · ' + UI.esc(domainOf(l.url)) + '</div>' +
      '</div>' +
      '<div class="link-acts">' +
        '<button data-act="open" aria-label="打开">↗</button>' +
        '<button data-act="edit" aria-label="编辑">✎</button>' +
      '</div>' +
    '</div>';
  }

  P.links = {
    fab: { label: '收藏链接', onClick: () => openForm(null) },
    render(view) {
      const all = Store.all('links');
      const list = platformFilter === 'all' ? all : all.filter(l => l.platform === platformFilter);

      view.innerHTML =
        '<div class="hero">' +
          '<div class="hero-txt"><h1>灵感收藏</h1><p>小红书 · 抖音 · 网页链接</p></div>' +
          '<div class="hero-actions">' +
            '<button class="icon-btn" id="l-new" aria-label="新增链接">＋</button>' +
          '</div>' +
        '</div>' +
        '<div class="chips" id="l-filter">' +
          [['all', '全部'], ['xhs', '小红书'], ['dy', '抖音'], ['other', '其他']]
            .map(([k, n]) => '<button class="chip' + (platformFilter === k ? ' active' : '') +
              '" data-p="' + k + '">' + n + '</button>').join('') +
        '</div>' +
        '<div class="card" id="l-list"></div>';

      view.querySelector('#l-new').onclick = () => openForm(null);
      view.querySelectorAll('[data-p]').forEach(b => {
        b.onclick = () => { platformFilter = b.dataset.p; P.links.render(view); };
      });

      const host = view.querySelector('#l-list');
      if (!list.length) {
        host.innerHTML = '<div class="empty"><span class="ico">🔗</span>还没有收藏的链接<br>' +
          '<button class="btn sm primary" style="margin-top:10px" id="l-add2">收藏一条</button></div>';
        host.querySelector('#l-add2').onclick = () => openForm(null);
        return;
      }
      host.innerHTML = '<div class="list">' + list.map(linkRow).join('') + '</div>';
      host.querySelectorAll('[data-link]').forEach(el => {
        const l = Store.find('links', el.dataset.link);
        el.querySelector('[data-act="open"]').onclick = e => {
          e.stopPropagation();
          global.open(l.url, '_blank', 'noopener');
        };
        el.querySelector('[data-act="edit"]').onclick = e => {
          e.stopPropagation();
          openForm(l);
        };
        el.querySelector('.link-main').onclick = () => {
          global.open(l.url, '_blank', 'noopener');
        };
      });
    }
  };

  global.Links = { openForm };
})(window);
