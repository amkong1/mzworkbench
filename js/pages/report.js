/* 月度总汇 */
(function (global) {
  'use strict';
  const P = global.Pages = global.Pages || {};
  let curMonth = null;
  let dailyMetric = 'in'; // in | out

  function collect(ym) {
    const recs = Store.all('records').filter(r => UI.monthKey(r.date) === ym);
    const appts = Store.all('appointments').filter(a => UI.monthKey(a.date) === ym);
    let inc = 0, out = 0;
    const byCat = {};
    const byMethod = {};
    const byType = {};
    recs.forEach(r => {
      const amt = Number(r.amount) || 0;
      if (r.type === 'out') { out += amt; return; }
      inc += amt;
      const c = r.category || '未分类';
      byCat[c] = (byCat[c] || 0) + amt;
      const m = r.method || '未填';
      byMethod[m] = (byMethod[m] || 0) + amt;
    });
    appts.forEach(a => {
      const t = a.type || '其他';
      byType[t] = byType[t] || { count: 0, amount: 0 };
      byType[t].count++;
      if (a.status === 'done') byType[t].amount += (Number(a.deposit) || 0) + (Number(a.balance) || 0);
    });
    const doneCount = appts.filter(a => a.status === 'done').length;
    const dim = UI.daysInMonth(ym);
    const daily = [];
    for (let d = 1; d <= dim; d++) {
      const ds = ym + '-' + UI.pad(d);
      const day = recs.filter(r => r.date === ds);
      let di = 0, dout = 0;
      day.forEach(r => r.type === 'out' ? dout += Number(r.amount) || 0 : di += Number(r.amount) || 0);
      daily.push({ label: String(d), value: dailyMetric === 'out' ? dout : di, sub: ds.slice(5), in: di, out: dout });
    }
    return { inc, out, net: inc - out, byCat, byMethod, byType, doneCount, daily, dim, apptCount: appts.length };
  }

  function sortObj(obj) {
    return Object.keys(obj).map(k => ({ name: k, value: obj[k] }))
      .sort((a, b) => b.value - a.value);
  }

  P.report = {
    render(view) {
      curMonth = curMonth || UI.monthKey(UI.todayStr());
      const d = collect(curMonth);
      const avg = d.doneCount ? d.inc / Math.max(1, d.doneCount) : 0;
      const activeDays = d.daily.filter(x => x.in > 0 || x.out > 0).length;
      const dailyAvg = activeDays ? d.inc / activeDays : 0;

      view.innerHTML =
        '<div class="hero">' +
          '<div class="hero-txt"><h1>月度总汇</h1><p>月底自动统计 · 一目了然</p></div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="cal-head" style="margin-bottom:12px">' +
            '<div class="month-picker">' +
              '<button class="mini-btn" data-nav="-1">‹</button>' +
              '<span class="m">' + UI.monthLabel(curMonth) + '</span>' +
              '<button class="mini-btn" data-nav="1">›</button>' +
            '</div>' +
            '<button class="btn sm ghost" id="exp-csv">导出 CSV</button>' +
          '</div>' +
          '<div class="stats" style="margin-bottom:10px">' +
            '<div class="stat gold"><div class="lab">总收入</div><div class="val">' + UI.money(d.inc) + '</div></div>' +
            '<div class="stat"><div class="lab">总支出</div><div class="val">' + UI.money(d.out) + '</div></div>' +
            '<div class="stat"><div class="lab">净收入</div><div class="val">' + UI.money(d.net) + '</div></div>' +
          '</div>' +
          '<div class="summary-grid">' +
            '<div class="cell"><div class="l">完成单数</div><div class="v">' + d.doneCount + ' 单</div></div>' +
            '<div class="cell"><div class="l">客单价</div><div class="v">' + UI.money(avg) + '</div></div>' +
            '<div class="cell"><div class="l">档期总数</div><div class="v">' + d.apptCount + ' 单</div></div>' +
            '<div class="cell"><div class="l">出勤天数</div><div class="v">' + activeDays + ' 天</div></div>' +
          '</div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-head">' +
            '<h2>每日' + (dailyMetric === 'out' ? '支出' : '收入') + '</h2>' +
            '<div class="legend">' +
              '<span><i style="background:' + (dailyMetric === 'out' ? 'var(--blue)' : 'var(--gold)') + '"></i>' +
              (dailyMetric === 'out' ? '支出' : '收入') + '</span>' +
            '</div>' +
          '</div>' +
          '<div class="segmented" style="margin-bottom:10px" id="metric-seg">' +
            '<button data-m="in"' + (dailyMetric === 'in' ? ' aria-pressed="true"' : ' aria-pressed="false"') + '>收入</button>' +
            '<button data-m="out"' + (dailyMetric === 'out' ? ' aria-pressed="true"' : ' aria-pressed="false"') + '>支出</button>' +
          '</div>' +
          '<div id="daily-chart"></div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-head"><h2>妆容类型分布</h2><span class="sub">按单数</span></div>' +
          '<div id="type-rank"></div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-head"><h2>收入构成</h2><span class="sub">按分类</span></div>' +
          '<div id="cat-rank"></div>' +
        '</div>' +

        '<div class="card">' +
          '<div class="card-head"><h2>收款方式</h2></div>' +
          '<div id="method-rank"></div>' +
        '</div>';

      // 图表：x 轴每 5 天一个标签，末尾标签与前一个至少间隔 2 个格子，避免重叠
      const xLabels = [];
      d.daily.forEach((x, i) => { if (i % 5 === 0) xLabels.push(i); });
      const last = d.daily.length - 1;
      if (last - (xLabels[xLabels.length - 1] || 0) >= 2) xLabels.push(last);
      Chart.barChart(view.querySelector('#daily-chart'), {
        values: d.daily,
        color: dailyMetric === 'out' ? 'var(--blue)' : 'var(--gold)',
        avg: Math.round(dailyAvg),
        height: 170,
        xLabels,
        format: v => UI.money(v),
        ariaLabel: '每日' + (dailyMetric === 'out' ? '支出' : '收入') + '柱状图'
      });

      const typeItems = Object.keys(d.byType)
        .map(k => ({ name: k, value: d.byType[k].count }))
        .sort((a, b) => b.value - a.value);
      Chart.rankBars(view.querySelector('#type-rank'), {
        items: typeItems,
        format: v => v + ' 单'
      });

      Chart.rankBars(view.querySelector('#cat-rank'), {
        items: sortObj(d.byCat),
        format: v => UI.money(v)
      });
      Chart.rankBars(view.querySelector('#method-rank'), {
        items: sortObj(d.byMethod),
        color: 'var(--blue)',
        format: v => UI.money(v)
      });

      view.querySelectorAll('[data-nav]').forEach(b => {
        b.onclick = () => {
          curMonth = UI.shiftMonth(curMonth, Number(b.dataset.nav));
          P.report.render(view);
        };
      });
      view.querySelectorAll('#metric-seg button').forEach(b => {
        b.onclick = () => { dailyMetric = b.dataset.m; P.report.render(view); };
      });
      view.querySelector('#exp-csv').onclick = () => exportCSV(curMonth);
    }
  };

  function exportCSV(ym) {
    const recs = Store.all('records').filter(r => UI.monthKey(r.date) === ym)
      .sort((a, b) => a.date.localeCompare(b.date));
    if (!recs.length) { UI.toast('本月没有数据'); return; }
    const rows = [['日期', '类型', '金额', '分类', '方式', '顾客', '备注']];
    recs.forEach(r => rows.push([
      r.date, r.type === 'out' ? '支出' : '收入', r.amount, r.category || '',
      r.method || '', r.customer || '', (r.note || '').replace(/\n/g, ' ')
    ]));
    const csv = '﻿' + rows.map(row =>
      row.map(c => '"' + String(c == null ? '' : c).replace(/"/g, '""') + '"').join(',')
    ).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '收支明细_' + ym + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    UI.toast('已导出 CSV');
  }
})(window);
