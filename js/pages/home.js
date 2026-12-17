/* 首页 */
(function (global) {
  'use strict';
  const P = global.Pages = global.Pages || {};

  function computeStats() {
    const d = Store.data();
    const ym = UI.monthKey(UI.todayStr());
    let income = 0, expense = 0, doneCount = 0, pending = 0;
    d.records.forEach(r => {
      if (UI.monthKey(r.date) !== ym) return;
      if (r.type === 'out') expense += Number(r.amount) || 0;
      else income += Number(r.amount) || 0;
    });
    d.appointments.forEach(a => {
      if (UI.monthKey(a.date) !== ym) return;
      if (a.status === 'done') doneCount++;
      else if (a.date >= UI.todayStr()) pending++;
    });
    return { income, expense, doneCount, pending, ym };
  }

  function upcoming() {
    const t = UI.todayStr();
    return Store.all('appointments')
      .filter(a => a.status !== 'done' && a.date >= t)
      .sort((x, y) => (x.date + (x.time || '')).localeCompare(y.date + (y.time || '')))
      .slice(0, 3);
  }

  function avatarHTML(s) {
    if (s.avatar) return '<img src="' + UI.esc(s.avatar) + '" alt="">';
    return UI.esc((s.shopName || '妆').slice(0, 1));
  }

  P.home = {
    fab: { label: '新增档期', onClick: () => global.Schedule && Schedule.openForm() },
    render(view) {
      const s = Store.settings();
      const st = computeStats();
      const ups = upcoming();
      const remains = st.income - st.expense;

      view.innerHTML =
        '<div class="hero">' +
          '<div class="avatar">' + avatarHTML(s) + '</div>' +
          '<div class="hero-txt">' +
            '<h1>' + UI.esc(s.shopName || '我的工作台') + '</h1>' +
            '<p>' + UI.esc(s.slogan || '') + '</p>' +
          '</div>' +
          '<div class="hero-actions">' +
            '<button class="icon-btn" id="btn-theme" aria-label="切换主题">◐</button>' +
            '<a class="icon-btn" href="#report" aria-label="月度总汇">▤</a>' +
          '</div>' +
        '</div>' +

        '<div class="stats">' +
          '<div class="stat gold">' +
            '<div class="lab">本月收入</div>' +
            '<div class="val">' + UI.money(st.income).replace('¥', '¥') + '</div>' +
          '</div>' +
          '<div class="stat">' +
            '<div class="lab">本月完成</div>' +
            '<div class="val">' + st.doneCount + '<span class="unit">单</span></div>' +
          '</div>' +
          '<div class="stat">' +
            '<div class="lab">待接待</div>' +
            '<div class="val">' + st.pending + '<span class="unit">单</span></div>' +
          '</div>' +
        '</div>' +

        '<div class="section-title">近期档期</div>' +
        '<div class="card" id="ups-card"></div>' +

        '<div class="section-title">快捷入口</div>' +
        '<div class="card">' +
          '<div class="quick-grid">' +
            quick('#schedule', '▦', '约妆日历') +
            quick('#finance', '¥', '收支明细') +
            quick('#report', '▤', '月度总汇') +
            quick('#works', '◫', '作品集') +
            quick('#links', '🔗', '灵感收藏') +
            quick('#me', '☺', '设置备份') +
          '</div>' +
        '</div>' +

        '<div class="card flat" style="background:var(--gold-soft);border-color:transparent">' +
          '<p style="font-size:12.5px;color:var(--gold-deep);line-height:1.6">' +
            '本月结余 <b style="font-size:15px">' + UI.money(remains) + '</b>' +
            '　收入 ' + UI.money(st.income) + ' · 支出 ' + UI.money(st.expense) +
          '</p>' +
        '</div>';

      // 近期档期
      const card = view.querySelector('#ups-card');
      if (!ups.length) {
        card.innerHTML = '<div class="empty"><span class="ico">▦</span>还没有待接待的档期<br>' +
          '<button class="btn sm primary" style="margin-top:10px" id="add-first">新增档期</button></div>';
        card.querySelector('#add-first').onclick = () => Schedule.openForm();
      } else {
        card.innerHTML = '<div class="list">' + ups.map(a => {
          const d = UI.parseDate(a.date);
          return '<div class="row" data-id="' + a.id + '">' +
            '<div class="apt-date"><b>' + (d ? d.getDate() : '') + '</b>' +
              '<span>' + Number(UI.monthKey(a.date).split('-')[1]) + '月</span></div>' +
            '<div class="grow">' +
              '<div class="t">' + UI.esc(a.customer || '未填姓名') +
                ' <span class="badge pending">' + UI.esc(a.type || '其他') + '</span></div>' +
              '<div class="s">' + UI.relativeDay(a.date) + ' ' +
                UI.esc(UI.timeText(a.time) || '未定时间') + '</div>' +
            '</div>' +
            '<button class="btn sm ghost" data-done="' + a.id + '">完成</button>' +
          '</div>';
        }).join('') + '</div>';
        card.querySelectorAll('.row').forEach(r => {
          r.addEventListener('click', e => {
            if (e.target.closest('[data-done]')) return;
            Schedule.openDetail(Store.find('appointments', r.dataset.id));
          });
        });
        card.querySelectorAll('[data-done]').forEach(b => {
          b.addEventListener('click', () => Schedule.complete(b.dataset.done));
        });
      }

      view.querySelector('#btn-theme').onclick = () => global.App.cycleTheme();
    }
  };

  function quick(href, ico, label) {
    return '<a class="quick" href="' + href + '">' +
      '<span class="quick-ico">' + ico + '</span>' +
      '<span>' + label + '</span></a>';
  }
})(window);
