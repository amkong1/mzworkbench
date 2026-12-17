/* 收支明细 */
(function (global) {
  'use strict';
  const P = global.Pages = global.Pages || {};
  let curMonth = null;
  let filter = 'all'; // all | in | out

  function monthRecords(ym) {
    return Store.all('records')
      .filter(r => UI.monthKey(r.date) === ym)
      .sort((a, b) => (b.date + (b.createdAt || 0)).localeCompare(a.date + (a.createdAt || 0)));
  }

  function sum(list) {
    let inc = 0, out = 0;
    list.forEach(r => {
      if (r.type === 'out') out += Number(r.amount) || 0;
      else inc += Number(r.amount) || 0;
    });
    return { inc, out, net: inc - out };
  }

  function recordRow(r) {
    const isOut = r.type === 'out';
    return '<div class="row" data-rec="' + r.id + '">' +
      '<div class="grow">' +
        '<div class="t">' + UI.esc(r.category || (isOut ? '支出' : '收入')) +
          (r.method ? ' <span class="badge">' + UI.esc(r.method) + '</span>' : '') + '</div>' +
        '<div class="s">' + UI.esc([r.customer, r.note].filter(Boolean).join(' · ') || '—') + '</div>' +
      '</div>' +
      '<div class="amt ' + (isOut ? 'out' : 'in') + '">' +
        (isOut ? '-' : '+') + UI.money(Math.abs(Number(r.amount) || 0)).replace('¥', '¥') + '</div>' +
    '</div>';
  }

  function openRecordForm(rec, presetType) {
    const s = Store.settings();
    const isEdit = !!(rec && rec.id);
    const r = rec || {
      type: presetType || 'in', date: UI.todayStr(), amount: '', method: s.payMethods[0],
      category: (presetType === 'out' ? s.expenseCategories : s.incomeCategories)[0],
      customer: '', note: ''
    };

    const wrap = document.createElement('div');
    wrap.innerHTML =
      '<div class="segmented" style="margin-bottom:14px" id="r-type">' +
        '<button data-t="in"' + (r.type !== 'out' ? ' aria-pressed="true"' : ' aria-pressed="false"') + '>收入</button>' +
        '<button data-t="out"' + (r.type === 'out' ? ' aria-pressed="true"' : ' aria-pressed="false"') + '>支出</button>' +
      '</div>' +
      UI.field('金额', '<input class="input" id="r-amount" type="number" inputmode="decimal" placeholder="0" value="' +
        (r.amount === 0 ? '' : (r.amount || '')) + '" style="font-size:24px;font-weight:600;letter-spacing:-.5px">') +
      '<div class="row-2">' +
        UI.field('日期', '<input class="input" type="date" id="r-date" value="' + r.date + '">') +
        UI.field('分类', '<select class="select" id="r-cat"></select>') +
      '</div>' +
      '<div class="row-2">' +
        UI.field('方式', '<select class="select" id="r-method">' +
          UI.optionsHTML(s.payMethods, r.method) + '</select>') +
        UI.field('顾客（选填）', '<input class="input" id="r-customer" maxlength="20" value="' +
          UI.esc(r.customer || '') + '">') +
      '</div>' +
      UI.field('备注', '<textarea class="textarea" id="r-note" maxlength="200" placeholder="选填">' +
        UI.esc(r.note || '') + '</textarea>');

    let curType = r.type === 'out' ? 'out' : 'in';
    function fillCats(selectedVal) {
      const list = curType === 'out' ? s.expenseCategories : s.incomeCategories;
      const sel = selectedVal && list.indexOf(selectedVal) > -1 ? selectedVal : list[0];
      wrap.querySelector('#r-cat').innerHTML = UI.optionsHTML(list, sel);
    }
    fillCats(r.category);

    wrap.querySelectorAll('#r-type button').forEach(b => {
      b.onclick = () => {
        curType = b.dataset.t;
        wrap.querySelectorAll('#r-type button').forEach(x =>
          x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
        fillCats(null);
      };
    });

    const extras = document.createElement('div');
    if (isEdit) {
      extras.innerHTML = '<button class="btn danger block" style="margin-top:14px" id="r-del">删除这条记录</button>';
      wrap.appendChild(extras);
    }

    const sheet = UI.openSheet({
      title: isEdit ? '编辑记录' : '记一笔',
      content: wrap,
      okText: '保存',
      onOk: ({ body }) => {
        const amount = Number(UI.val(body, '#r-amount'));
        if (!amount || amount <= 0) { UI.toast('请输入金额'); return false; }
        const payload = {
          type: curType,
          date: UI.val(body, '#r-date') || UI.todayStr(),
          amount,
          category: UI.val(body, '#r-cat'),
          method: UI.val(body, '#r-method'),
          customer: UI.val(body, '#r-customer'),
          note: UI.val(body, '#r-note')
        };
        if (isEdit) Store.update('records', r.id, payload);
        else Store.add('records', payload);
        UI.toast(isEdit ? '已保存' : '已记录');
        global.App.refresh();
      }
    });

    if (isEdit) {
      extras.querySelector('#r-del').onclick = async () => {
        const ok = await UI.confirmDialog({
          title: '删除记录', message: '删除后不可恢复。', okText: '删除', danger: true
        });
        if (!ok) return;
        Store.remove('records', r.id);
        sheet.close();
        UI.toast('已删除');
        global.App.refresh();
      };
    }
    setTimeout(() => {
      const amt = wrap.querySelector('#r-amount');
      if (amt && global.innerWidth > 640) amt.focus({ preventScroll: true });
    }, 150);
    return sheet;
  }

  P.finance = {
    fab: { label: '记一笔', onClick: () => openRecordForm(null, 'in') },
    render(view) {
      curMonth = curMonth || UI.monthKey(UI.todayStr());
      const all = monthRecords(curMonth);
      const list = filter === 'all' ? all : all.filter(r => (r.type === 'out' ? 'out' : 'in') === filter);
      const t = sum(all);

      view.innerHTML =
        '<div class="hero">' +
          '<div class="hero-txt"><h1>收支明细</h1><p>每日收入记录 · 月底自动汇总</p></div>' +
          '<div class="hero-actions">' +
            '<a class="icon-btn" href="#report" aria-label="月报">▤</a>' +
          '</div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="cal-head" style="margin-bottom:12px">' +
            '<div class="month-picker">' +
              '<button class="mini-btn" data-nav="-1">‹</button>' +
              '<span class="m">' + UI.monthLabel(curMonth) + '</span>' +
              '<button class="mini-btn" data-nav="1">›</button>' +
            '</div>' +
            '<button class="btn sm ghost" data-today>本月</button>' +
          '</div>' +
          '<div class="summary-grid">' +
            '<div class="cell"><div class="l">收入</div><div class="v in">' + UI.money(t.inc) + '</div></div>' +
            '<div class="cell"><div class="l">支出</div><div class="v out">' + UI.money(t.out) + '</div></div>' +
            '<div class="cell"><div class="l">结余</div><div class="v">' + UI.money(t.net) + '</div></div>' +
            '<div class="cell"><div class="l">笔数</div><div class="v">' + all.length + ' 笔</div></div>' +
          '</div>' +
        '</div>' +

        '<div class="chips" id="f-filter">' +
          '<button class="chip' + (filter === 'all' ? ' active' : '') + '" data-f="all">全部</button>' +
          '<button class="chip' + (filter === 'in' ? ' active' : '') + '" data-f="in">收入</button>' +
          '<button class="chip' + (filter === 'out' ? ' active' : '') + '" data-f="out">支出</button>' +
        '</div>' +

        '<div class="card" id="rec-list"></div>';

      // 列表
      const host = view.querySelector('#rec-list');
      if (!list.length) {
        host.innerHTML = '<div class="empty"><span class="ico">✎</span>本月还没有记录<br>' +
          '<button class="btn sm primary" style="margin-top:10px" id="rec-add">记一笔</button></div>';
        host.querySelector('#rec-add').onclick = () => openRecordForm(null, 'in');
      } else {
        const groups = {};
        list.forEach(r => { (groups[r.date] = groups[r.date] || []).push(r); });
        const dates = Object.keys(groups).sort((a, b) => b.localeCompare(a));
        host.innerHTML = dates.map(date => {
          const g = sum(groups[date]);
          return '<div class="day-group">' +
            '<div class="day-head"><b>' + date.slice(5).replace('-', '/') + ' ' + UI.weekday(date) + '</b>' +
              '<span>' + (g.inc ? '收 ' + UI.money(g.inc) : '') +
              (g.inc && g.out ? ' · ' : '') +
              (g.out ? '支 ' + UI.money(g.out) : '') + '</span></div>' +
            '<div class="list">' + groups[date].map(recordRow).join('') + '</div>' +
          '</div>';
        }).join('');
        host.querySelectorAll('[data-rec]').forEach(el => {
          el.onclick = () => openRecordForm(Store.find('records', el.dataset.rec));
        });
      }

      view.querySelectorAll('[data-nav]').forEach(b => {
        b.onclick = () => {
          curMonth = UI.shiftMonth(curMonth, Number(b.dataset.nav));
          P.finance.render(view);
        };
      });
      view.querySelector('[data-today]').onclick = () => {
        curMonth = UI.monthKey(UI.todayStr());
        P.finance.render(view);
      };
      view.querySelectorAll('[data-f]').forEach(b => {
        b.onclick = () => { filter = b.dataset.f; P.finance.render(view); };
      });
    }
  };

  global.Finance = { openRecordForm };
})(window);
