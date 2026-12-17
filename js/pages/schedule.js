/* 档期日历 */
(function (global) {
  'use strict';
  const P = global.Pages = global.Pages || {};
  let curMonth = null;
  let selected = null;

  function ensureState() {
    const t = UI.todayStr();
    curMonth = curMonth || UI.monthKey(t);
    selected = selected || t;
  }

  function apptsOf(date) {
    return Store.all('appointments').filter(a => a.date === date)
      .sort((x, y) => (x.time || '99:99').localeCompare(y.time || '99:99'));
  }

  function countsByDate() {
    const map = {};
    Store.all('appointments').forEach(a => {
      if (!map[a.date]) map[a.date] = { total: 0, pending: 0, done: 0 };
      map[a.date].total++;
      if (a.status === 'done') map[a.date].done++; else map[a.date].pending++;
    });
    return map;
  }

  /* ---------- 日历 ---------- */
  function renderCal(host) {
    const counts = countsByDate();
    const [y, m] = curMonth.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const startWeek = (first.getDay() + 6) % 7; // 周一为首列
    const dim = UI.daysInMonth(curMonth);
    const prevDim = UI.daysInMonth(UI.shiftMonth(curMonth, -1));
    const today = UI.todayStr();

    let cells = '';
    for (let i = 0; i < startWeek; i++) {
      const day = prevDim - startWeek + i + 1;
      cells += '<button class="cal-cell out" disabled>' + day + '</button>';
    }
    for (let d = 1; d <= dim; d++) {
      const ds = curMonth + '-' + UI.pad(d);
      const c = counts[ds];
      const cls = ['cal-cell'];
      if (ds === today) cls.push('today');
      if (ds === selected) cls.push('sel');
      let dots = '';
      if (c) {
        dots = '<span class="cal-dots">';
        for (let i = 0; i < Math.min(c.pending, 3); i++) dots += '<i></i>';
        for (let i = 0; i < Math.min(c.done, 2); i++) dots += '<i class="done"></i>';
        dots += '</span>';
      }
      cells += '<button class="' + cls.join(' ') + '" data-date="' + ds + '">' +
        '<span>' + d + '</span>' + (dots || '<span style="height:5px"></span>') + '</button>';
    }
    const total = startWeek + dim;
    const tail = (7 - (total % 7)) % 7;
    for (let i = 1; i <= tail; i++) {
      cells += '<button class="cal-cell out" disabled>' + i + '</button>';
    }

    host.innerHTML =
      '<div class="cal-head">' +
        '<div class="month-picker">' +
          '<button class="mini-btn" data-nav="-1" aria-label="上个月">‹</button>' +
          '<span class="m">' + y + '年' + m + '月</span>' +
          '<button class="mini-btn" data-nav="1" aria-label="下个月">›</button>' +
        '</div>' +
        '<button class="btn sm ghost" data-today>回到今天</button>' +
      '</div>' +
      '<div class="cal-grid">' +
        ['一', '二', '三', '四', '五', '六', '日']
          .map(w => '<div class="wd">' + w + '</div>').join('') +
        cells +
      '</div>';

    host.querySelectorAll('[data-nav]').forEach(b => {
      b.onclick = () => {
        curMonth = UI.shiftMonth(curMonth, Number(b.dataset.nav));
        renderCal(host);
        renderDay(document.getElementById('day-panel'));
      };
    });
    host.querySelector('[data-today]').onclick = () => {
      const t = UI.todayStr();
      curMonth = UI.monthKey(t);
      selected = t;
      renderCal(host);
      renderDay(document.getElementById('day-panel'));
    };
    host.querySelectorAll('[data-date]').forEach(b => {
      b.onclick = () => {
        selected = b.dataset.date;
        renderCal(host);
        renderDay(document.getElementById('day-panel'));
      };
    });
  }

  /* ---------- 某日列表 ---------- */
  function renderDay(host) {
    if (!host) return;
    const list = apptsOf(selected);
    const d = UI.parseDate(selected);
    host.innerHTML =
      '<div class="card-head" style="margin-bottom:8px">' +
        '<h2>' + (d ? (d.getMonth() + 1) + '月' + d.getDate() + '日' : '') +
        ' <span class="sub">' + UI.weekday(selected) + '</span></h2>' +
        '<button class="btn sm" id="day-add">＋ 新增</button>' +
      '</div>' +
      (list.length ? '<div class="list">' + list.map(a => aptRow(a)).join('') + '</div>'
        : '<div class="empty"><span class="ico">☾</span>这天还没有档期</div>');

    host.querySelector('#day-add').onclick = () => openForm(null, selected);
    host.querySelectorAll('[data-apt]').forEach(el => {
      el.addEventListener('click', e => {
        if (e.target.closest('button[data-act]')) return;
        openDetail(Store.find('appointments', el.dataset.apt));
      });
    });
    host.querySelectorAll('button[data-act]').forEach(b => {
      b.addEventListener('click', () => {
        const a = Store.find('appointments', b.closest('[data-apt]').dataset.apt);
        if (b.dataset.act === 'done') complete(a.id);
        else openDetail(a);
      });
    });
  }

  function aptRow(a) {
    const done = a.status === 'done';
    return '<div class="apt-card" data-apt="' + a.id + '">' +
      '<div class="time">' + UI.esc(a.time || '--:--') + '</div>' +
      '<div class="info">' +
        '<div class="n">' + UI.esc(a.customer || '未填姓名') +
          ' <span class="badge ' + (done ? 'done' : 'pending') + '">' +
          (done ? '已完成' : '待接待') + '</span></div>' +
        '<div class="d">' + UI.esc(a.type || '其他') +
          (a.phone ? ' · ' + UI.esc(a.phone) : '') +
          (a.note ? ' · ' + UI.esc(a.note) : '') + '</div>' +
      '</div>' +
      (done ? '<button class="btn sm ghost" data-act="view">详情</button>'
            : '<button class="btn sm primary" data-act="done">完成</button>') +
    '</div>';
  }

  /* ---------- 表单 ---------- */
  function openForm(appt, presetDate) {
    const s = Store.settings();
    const isEdit = !!(appt && appt.id);
    const a = appt || {
      date: presetDate || UI.todayStr(), time: '10:00', customer: '', phone: '',
      type: s.makeupTypes[0], deposit: '', balance: '', note: '', status: 'pending'
    };
    const html =
      UI.field('选择日期', '<input class="input" type="date" id="f-date" value="' + a.date + '">') +
      '<div class="row-2">' +
        UI.field('到店时间', '<input class="input" type="time" id="f-time" value="' + (a.time || '10:00') + '">') +
        UI.field('妆容类型', '<select class="select" id="f-type">' +
          UI.optionsHTML(s.makeupTypes, a.type) + '</select>') +
      '</div>' +
      UI.field('顾客姓名', '<input class="input" id="f-customer" placeholder="如：王女士" maxlength="20" value="' +
        UI.esc(a.customer) + '">') +
      UI.field('联系电话（选填）', '<input class="input" id="f-phone" type="tel" inputmode="tel" maxlength="20" value="' +
        UI.esc(a.phone || '') + '">') +
      '<div class="row-2">' +
        UI.field('定金', '<input class="input" id="f-deposit" type="number" inputmode="decimal" placeholder="0" value="' + (a.deposit || '') + '">') +
        UI.field('尾款', '<input class="input" id="f-balance" type="number" inputmode="decimal" placeholder="0" value="' + (a.balance || '') + '">') +
      '</div>' +
      UI.field('备注', '<textarea class="textarea" id="f-note" maxlength="200" placeholder="妆容要求、地址、注意事项…">' +
        UI.esc(a.note || '') + '</textarea>');

    UI.openSheet({
      title: isEdit ? '编辑档期' : '新增档期',
      content: html,
      okText: '保存',
      onOk: ({ body }) => {
        const date = UI.val(body, '#f-date');
        if (!date) { UI.toast('请选择日期'); return false; }
        const payload = {
          date,
          time: UI.val(body, '#f-time') || '10:00',
          customer: UI.val(body, '#f-customer'),
          phone: UI.val(body, '#f-phone'),
          type: UI.val(body, '#f-type'),
          deposit: Number(UI.val(body, '#f-deposit')) || 0,
          balance: Number(UI.val(body, '#f-balance')) || 0,
          note: UI.val(body, '#f-note')
        };
        if (isEdit) {
          Store.update('appointments', a.id, payload);
          UI.toast('已更新');
        } else {
          Store.add('appointments', Object.assign({ status: 'pending' }, payload));
          UI.toast('已新增档期');
        }
        curMonth = UI.monthKey(date);
        selected = date;
        global.App.refresh();
      }
    });
  }

  /* ---------- 详情 ---------- */
  function openDetail(a) {
    if (!a) return;
    const done = a.status === 'done';
    const total = (Number(a.deposit) || 0) + (Number(a.balance) || 0);
    const html =
      '<div class="detail-box">' +
        '<div class="detail-line"><span>日期</span><b>' + a.date + ' ' + UI.weekday(a.date) +
          ' ' + UI.esc(a.time || '') + '</b></div>' +
        '<div class="detail-line"><span>顾客</span><b>' + UI.esc(a.customer || '—') + '</b></div>' +
        (a.phone ? '<div class="detail-line"><span>电话</span><b><a href="tel:' + UI.esc(a.phone) + '">' +
          UI.esc(a.phone) + '</a></b></div>' : '') +
        '<div class="detail-line"><span>妆容</span><b>' + UI.esc(a.type || '—') + '</b></div>' +
        '<div class="detail-line"><span>定金 / 尾款</span><b>' + UI.money(a.deposit || 0) + ' / ' +
          UI.money(a.balance || 0) + '</b></div>' +
        '<div class="detail-line"><span>合计</span><b style="color:var(--gold)">' + UI.money(total) + '</b></div>' +
        '<div class="detail-line"><span>状态</span><b>' + (done ? '已完成' : '待接待') + '</b></div>' +
        (a.note ? '<div style="margin-top:10px;padding:10px;background:var(--surface-2);' +
          'border-radius:10px;font-size:13px;color:var(--text-2);white-space:pre-wrap">' +
          UI.esc(a.note) + '</div>' : '') +
      '</div>';

    const wrap = document.createElement('div');
    wrap.innerHTML = html;
    const acts = document.createElement('div');
    acts.className = 'btn-row';
    acts.style.marginTop = '14px';
    acts.innerHTML =
      (done ? '' : '<button class="btn primary" style="flex:1" data-x="done">标记完成</button>') +
      '<button class="btn" style="flex:1" data-x="edit">编辑</button>' +
      '<button class="btn danger" data-x="del">删除</button>';
    wrap.appendChild(acts);

    const sheet = UI.openSheet({
      title: done ? '档期详情' : '档期详情',
      content: wrap,
      footer: false
    });

    acts.querySelector('[data-x="edit"]').onclick = () => { sheet.close(); openForm(a); };
    acts.querySelector('[data-x="del"]').onclick = async () => {
      const ok = await UI.confirmDialog({
        title: '删除档期',
        message: '删除后不可恢复' + (done ? '，关联的收款记录也会一并删除。' : '。'),
        okText: '删除', danger: true
      });
      if (!ok) return;
      Store.all('records').filter(r => r.appointmentId === a.id)
        .forEach(r => Store.remove('records', r.id));
      Store.remove('appointments', a.id);
      sheet.close();
      UI.toast('已删除');
      global.App.refresh();
    };
    const dbtn = acts.querySelector('[data-x="done"]');
    if (dbtn) dbtn.onclick = () => { sheet.close(); complete(a.id); };
  }

  /* ---------- 完成档期 → 生成收入 ---------- */
  function complete(id) {
    const a = Store.find('appointments', id);
    if (!a) return;
    const s = Store.settings();
    const total = (Number(a.deposit) || 0) + (Number(a.balance) || 0);
    const html =
      '<p style="font-size:13px;color:var(--text-2);margin-bottom:12px">' +
        UI.esc(a.customer || '本单') + ' · ' + UI.esc(a.type || '') +
        '，完成后将自动记入收入。</p>' +
      UI.field('收款金额', '<input class="input" id="c-amount" type="number" inputmode="decimal" value="' +
        (total || '') + '" placeholder="0">') +
      UI.field('收款方式', '<select class="select" id="c-method">' +
        UI.optionsHTML(s.payMethods, s.payMethods[0]) + '</select>') +
      UI.field('收入分类', '<select class="select" id="c-cat">' +
        UI.optionsHTML(s.incomeCategories, s.incomeCategories[0]) + '</select>') +
      UI.field('日期', '<input class="input" type="date" id="c-date" value="' + UI.todayStr() + '">');

    UI.openSheet({
      title: '完成档期并记收入',
      content: html,
      okText: '确认完成',
      onOk: ({ body }) => {
        const amount = Number(UI.val(body, '#c-amount')) || 0;
        if (amount <= 0) { UI.toast('请输入收款金额'); return false; }
        Store.update('appointments', id, { status: 'done' });
        Store.add('records', {
          type: 'in',
          date: UI.val(body, '#c-date') || UI.todayStr(),
          amount,
          category: UI.val(body, '#c-cat'),
          method: UI.val(body, '#c-method'),
          customer: a.customer || '',
          note: '档期完成 · ' + (a.type || ''),
          appointmentId: a.id,
          linked: true
        });
        UI.toast('已完成，收入已记录');
        global.App.refresh();
      }
    });
  }

  P.schedule = {
    fab: { label: '新增档期', onClick: () => openForm(null, UI.todayStr()) },
    render(view) {
      ensureState();
      view.innerHTML =
        '<div class="hero">' +
          '<div class="hero-txt"><h1>约妆日历</h1>' +
            '<p>管理接单档期 · 临近提醒</p></div>' +
          '<div class="hero-actions">' +
            '<button class="icon-btn" id="sch-add" aria-label="新增档期">＋</button>' +
          '</div>' +
        '</div>' +
        '<div class="card" id="cal-panel"></div>' +
        '<div class="card" id="day-panel"></div>';
      renderCal(view.querySelector('#cal-panel'));
      renderDay(view.querySelector('#day-panel'));
      view.querySelector('#sch-add').onclick = () => openForm(null, selected);
    }
  };

  global.Schedule = { openForm, openDetail, complete };
})(window);
