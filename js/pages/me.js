/* 我的：个人设置 / 分类管理 / 备份恢复 */
(function (global) {
  'use strict';
  const P = global.Pages = global.Pages || {};

  const LIST_DEFS = {
    makeupTypes: { title: '妆容类型', tip: '新增档期时可选的类型' },
    workCategories: { title: '作品分类', tip: '作品集的分类标签' },
    incomeCategories: { title: '收入分类', tip: '记账时的收入分类' },
    expenseCategories: { title: '支出分类', tip: '记账时的支出分类' },
    payMethods: { title: '收款方式', tip: '如微信、支付宝、现金' }
  };

  function bytes(n) {
    if (!n) return '0 B';
    const u = ['B', 'KB', 'MB', 'GB'];
    const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
    return (n / Math.pow(1024, i)).toFixed(i ? 1 : 0) + ' ' + u[i];
  }

  function editProfile() {
    const s = Store.settings();
    const wrap = document.createElement('div');
    wrap.innerHTML =
      '<div style="text-align:center;margin-bottom:14px">' +
        '<div class="avatar" id="p-avatar" style="width:76px;height:76px;margin:0 auto;cursor:pointer;font-size:26px">' +
          (s.avatar ? '<img src="' + UI.esc(s.avatar) + '" alt="">'
            : UI.esc((s.shopName || '妆').slice(0, 1))) +
        '</div>' +
        '<div style="font-size:11.5px;color:var(--text-3);margin-top:6px">点击头像更换</div>' +
        '<input type="file" id="p-file" accept="image/*" hidden>' +
      '</div>' +
      UI.field('工作台名称', '<input class="input" id="p-name" maxlength="16" value="' +
        UI.esc(s.shopName || '') + '">') +
      UI.field('个性签名', '<input class="input" id="p-slogan" maxlength="40" value="' +
        UI.esc(s.slogan || '') + '">');

    let avatar = s.avatar;
    const file = wrap.querySelector('#p-file');
    wrap.querySelector('#p-avatar').onclick = () => file.click();
    file.onchange = async () => {
      const f = file.files && file.files[0];
      if (!f) return;
      try {
        const blob = await Store.compressImage(f, 240, 0.8);
        const reader = new FileReader();
        reader.onload = () => {
          avatar = reader.result;
          wrap.querySelector('#p-avatar').innerHTML = '<img src="' + avatar + '" alt="">';
        };
        reader.readAsDataURL(blob);
      } catch (e) { UI.toast('头像读取失败'); }
    };

    UI.openSheet({
      title: '编辑资料',
      content: wrap,
      onOk: ({ body }) => {
        Store.updateSettings({
          shopName: UI.val(body, '#p-name') || '美妆工作台',
          slogan: UI.val(body, '#p-slogan'),
          avatar
        });
        UI.toast('已保存');
        global.App.refresh();
      }
    });
  }

  function editList(key) {
    const def = LIST_DEFS[key];
    const s = Store.settings();
    let items = (s[key] || []).slice();

    const wrap = document.createElement('div');
    wrap.innerHTML = '<p style="font-size:12.5px;color:var(--text-3);margin-bottom:10px">' +
      UI.esc(def.tip) + '　至少保留 1 项</p><div id="list-editor"></div>' +
      '<div style="display:flex;gap:8px;margin-top:10px">' +
        '<input class="input" id="new-item" maxlength="12" placeholder="添加新项">' +
        '<button class="btn" id="add-item" style="flex:0 0 auto">添加</button>' +
      '</div>';

    function paint() {
      const box = wrap.querySelector('#list-editor');
      box.innerHTML = items.map((v, i) =>
        '<div class="row" style="padding:8px 0">' +
          '<div class="grow"><div class="t" style="font-size:14px">' + UI.esc(v) + '</div></div>' +
          '<button class="mini-btn" data-act="up" data-i="' + i + '" aria-label="上移">↑</button>' +
          '<button class="mini-btn" data-act="down" data-i="' + i + '" aria-label="下移">↓</button>' +
          '<button class="mini-btn" data-act="del" data-i="' + i + '" aria-label="删除">✕</button>' +
        '</div>').join('');
      box.querySelectorAll('[data-act]').forEach(b => {
        b.onclick = () => {
          const i = Number(b.dataset.i);
          if (b.dataset.act === 'del') {
            if (items.length <= 1) { UI.toast('至少保留一项'); return; }
            items.splice(i, 1);
          } else if (b.dataset.act === 'up' && i > 0) {
            [items[i - 1], items[i]] = [items[i], items[i - 1]];
          } else if (b.dataset.act === 'down' && i < items.length - 1) {
            [items[i + 1], items[i]] = [items[i], items[i + 1]];
          }
          paint();
        };
      });
    }
    paint();

    function addItem() {
      const inp = wrap.querySelector('#new-item');
      const v = inp.value.trim();
      if (!v) return;
      if (items.indexOf(v) > -1) { UI.toast('已存在'); return; }
      items.push(v);
      inp.value = '';
      inp.focus();
      paint();
    }
    wrap.querySelector('#add-item').onclick = addItem;
    wrap.querySelector('#new-item').addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); addItem(); }
    });

    UI.openSheet({
      title: '管理' + def.title,
      content: wrap,
      onOk: () => {
        const patch = {};
        patch[key] = items;
        Store.updateSettings(patch);
        UI.toast('已保存');
        global.App.refresh();
      }
    });
  }

  async function exportBackup() {
    UI.toast('正在打包，请稍候…');
    try {
      // 逐张图片打包，内存里只留当前一张，图片多也不会卡死
      let last = 0;
      const blob = await Store.exportBackupBlob((done, total) => {
        const now = Date.now();
        if (done < total && now - last > 700) {
          last = now;
          UI.toast('正在打包 ' + done + ' / ' + total + ' 张…');
        }
      });
      const name = '美妆工作台备份_' + UI.todayStr() + '.json';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 8000);
      Store.updateSettings({ lastBackupAt: new Date().toISOString() });
      UI.toast('备份已导出（' + bytes(blob.size) + '）');
    } catch (e) {
      console.error(e);
      UI.toast('导出失败：' + (e.message || '未知错误'));
    }
  }

  function importBackup() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = async () => {
      const f = input.files && input.files[0];
      if (!f) return;
      const ok = await UI.confirmDialog({
        title: '从备份恢复',
        message: '导入将覆盖当前设备上的全部数据（档期、收支、作品、收藏），确定继续？',
        okText: '继续导入'
      });
      if (!ok) return;
      try {
        UI.toast('正在导入…');
        // 流式读取：图片逐张解析写入，不会把整个备份同时读进内存
        let last = 0;
        const res = await Store.importBackupFile(f, (done, total) => {
          const now = Date.now();
          if (done < total && now - last > 700) {
            last = now;
            UI.toast('正在导入 ' + Math.round(done / total * 100) + '%…');
          }
        });
        UI.toast('导入完成' + (res && res.images ? '（' + res.images + ' 张图片）' : ''));
        global.App.refresh();
      } catch (e) {
        console.error(e);
        UI.toast('导入失败：' + (e.message || '文件损坏'));
      }
    };
    input.click();
  }

  async function refreshStorage(view) {
    const el = view.querySelector('#storage-info');
    if (!el) return;
    const est = await Store.storageEstimate();
    const imgCount = await Store.countImages();
    const d = Store.data();
    el.textContent = (est
      ? '已用 ' + bytes(est.usage) + (est.quota ? ' / 约 ' + bytes(est.quota) : '')
      : '无法获取') +
      '　·　图片 ' + imgCount + ' 张' +
      '　·　档期 ' + d.appointments.length +
      '　·　记录 ' + d.records.length;
  }

  P.me = {
    render(view) {
      const s = Store.settings();
      const theme = (s.theme === 'pink' || s.theme === 'dark') ? s.theme : 'auto';
      const lastBackup = s.lastBackupAt
        ? new Date(s.lastBackupAt).toLocaleDateString('zh-CN')
        : '从未备份';

      view.innerHTML =
        '<div class="hero">' +
          '<div class="avatar" id="me-avatar" style="width:58px;height:58px;font-size:22px;cursor:pointer">' +
            (s.avatar ? '<img src="' + UI.esc(s.avatar) + '" alt="">'
              : UI.esc((s.shopName || '妆').slice(0, 1))) +
          '</div>' +
          '<div class="hero-txt">' +
            '<h1>' + UI.esc(s.shopName || '美妆工作台') + '</h1>' +
            '<p>' + UI.esc(s.slogan || '') + '</p>' +
          '</div>' +
          '<div class="hero-actions"><button class="icon-btn" id="me-edit" aria-label="编辑资料">✎</button></div>' +
        '</div>' +

        '<div class="section-title">外观</div>' +
        '<div class="card">' +
          '<div class="segmented" id="theme-seg">' +
            ['auto', 'pink', 'dark'].map(t =>
              '<button data-t="' + t + '"' + (theme === t ? ' aria-pressed="true"' : ' aria-pressed="false"') + '>' +
              ({ auto: '跟随系统', pink: '粉色', dark: '深色' })[t] + '</button>').join('') +
          '</div>' +
        '</div>' +

        '<div class="section-title">分类与选项</div>' +
        '<div class="card">' +
          Object.keys(LIST_DEFS).map(k =>
            '<div class="row" data-list="' + k + '" style="cursor:pointer">' +
              '<div class="grow"><div class="t">' + LIST_DEFS[k].title + '</div>' +
                '<div class="s">' + UI.esc((s[k] || []).join('、')) + '</div></div>' +
              '<span style="color:var(--text-3)">›</span>' +
            '</div>').join('') +
        '</div>' +

        '<div class="section-title">数据</div>' +
        '<div class="card">' +
          '<div class="row">' +
            '<div class="grow"><div class="t">备份恢复</div>' +
              '<div class="s" id="storage-info">正在计算…</div></div>' +
          '</div>' +
          '<div class="btn-row" style="margin-top:10px">' +
            '<button class="btn primary" style="flex:1" id="btn-export">导出备份</button>' +
            '<button class="btn" style="flex:1" id="btn-import">导入备份</button>' +
          '</div>' +
          '<div style="font-size:11.5px;color:var(--text-3);margin-top:8px;line-height:1.6">' +
            '上次备份：' + lastBackup + '<br>数据仅保存在本机浏览器，清理浏览器数据会导致丢失，建议每月导出一次备份文件。</div>' +
          '<button class="btn danger block" style="margin-top:12px" id="btn-clear">清空全部数据</button>' +
        '</div>' +

        '<div class="section-title">云同步（GitHub 私有仓库）</div>' +
        '<div class="card" id="sync-card"></div>' +

        '<div class="section-title">关于</div>' +
        '<div class="card">' +
          '<div class="row"><div class="grow"><div class="t">美妆工作台</div>' +
            '<div class="s">v1.0 · 纯本地存储，无服务器</div></div></div>' +
          '<div class="row"><div class="grow"><div class="t">安装到桌面</div>' +
            '<div class="s">Safari：分享 → 添加到主屏幕；Chrome：菜单 → 安装应用</div></div></div>' +
          '<div class="row"><div class="grow"><div class="t"><a href="#home">返回首页</a></div></div></div>' +
        '</div>';

      view.querySelector('#me-avatar').onclick = editProfile;
      view.querySelector('#me-edit').onclick = editProfile;
      view.querySelectorAll('[data-list]').forEach(el => {
        el.onclick = () => editList(el.dataset.list);
      });
      view.querySelectorAll('#theme-seg button').forEach(b => {
        b.onclick = () => {
          Store.updateSettings({ theme: b.dataset.t });
          global.App.applyTheme();
          P.me.render(view);
        };
      });
      view.querySelector('#btn-export').onclick = exportBackup;
      view.querySelector('#btn-import').onclick = importBackup;
      view.querySelector('#btn-clear').onclick = async () => {
        const ok = await UI.confirmDialog({
          title: '清空全部数据',
          message: '所有档期、收支、作品图片和收藏都将被删除，且无法恢复。建议先导出备份。',
          okText: '确认清空', danger: true
        });
        if (!ok) return;
        const ok2 = await UI.confirmDialog({
          title: '再次确认',
          message: '真的要清空吗？此操作不可撤销。',
          okText: '清空', danger: true
        });
        if (!ok2) return;
        Store.clearAll();
        try { await Store.deleteImageFiles(await Store.getAllImageKeys()); } catch (e) {}
        UI.toast('已清空');
        global.App.refresh();
      };

      refreshStorage(view);
      if (global.Sync && global.Sync.renderUI) global.Sync.renderUI(view.querySelector('#sync-card'));
    }
  };

  global.Me = { editProfile, exportBackup, importBackup };
})(window);
