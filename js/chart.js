/* ===== 简易 SVG 图表：柱状 / 排行条 ===== */
(function (global) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const VW = 320;

  function el(name, attrs) {
    const n = document.createElementNS(NS, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }

  function barPath(x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, h, w / 2));
    const bottom = y + h;
    return 'M' + x + ',' + bottom +
      'V' + (y + rr) +
      'a' + rr + ',' + rr + ' 0 0 1 ' + rr + ',' + -rr +
      'h' + (w - rr * 2) +
      'a' + rr + ',' + rr + ' 0 0 1 ' + rr + ',' + rr +
      'V' + bottom + 'Z';
  }

  /**
   * 日柱状图
   * opts: { values:[{label, value, sub}], color, height, avg, format(v), xLabels:[idx] }
   */
  function barChart(host, opts) {
    host.innerHTML = '';
    const values = opts.values || [];
    const color = opts.color || 'var(--gold)';
    const H = opts.height || 148;
    const padB = 20, padT = 10;
    const plotH = H - padB - padT;
    const max = Math.max(1, ...values.map(v => Number(v.value) || 0));
    const n = values.length || 1;
    const slot = VW / n;
    const barW = Math.max(2, Math.min(14, slot * 0.62));

    const wrap = document.createElement('div');
    wrap.className = 'chart-wrap';

    const svg = el('svg', {
      class: 'chart-svg', viewBox: '0 0 ' + VW + ' ' + H,
      preserveAspectRatio: 'none', role: 'img',
      'aria-label': opts.ariaLabel || '数据图表'
    });
    svg.style.height = H + 'px';

    // 网格线（3 条，recessive）
    const gridCount = 3;
    for (let g = 0; g <= gridCount; g++) {
      const y = padT + (plotH / gridCount) * g;
      svg.appendChild(el('line', {
        x1: 0, x2: VW, y1: y, y2: y,
        stroke: 'var(--line)', 'stroke-width': g === gridCount ? 1 : 0.6,
        'stroke-dasharray': g === gridCount ? '' : '3 4', opacity: g === gridCount ? 1 : 0.7
      }));
    }

    const tip = document.createElement('div');
    tip.className = 'chart-tip';

    values.forEach((v, i) => {
      const raw = Number(v.value) || 0;
      const h = raw > 0 ? Math.max(2, (raw / max) * plotH) : 0;
      const x = i * slot + (slot - barW) / 2;
      const y = padT + plotH - h;

      if (h > 0) {
        const p = el('path', { d: barPath(x, y, barW, h, 3), fill: color });
        p.style.opacity = '1';
        svg.appendChild(p);
      }

      // 命中区域（比柱子宽，方便手指点）
      const hit = el('rect', {
        x: i * slot, y: padT, width: slot, height: plotH, fill: 'transparent'
      });
      hit.style.cursor = 'pointer';
      hit.addEventListener('pointerenter', () => showTip(v, i));
      hit.addEventListener('pointerdown', () => showTip(v, i));
      svg.appendChild(hit);
    });

    // 平均线
    if (opts.avg && opts.avg > 0) {
      const y = padT + plotH - (opts.avg / max) * plotH;
      svg.appendChild(el('line', {
        x1: 0, x2: VW, y1: y, y2: y,
        stroke: 'var(--text-3)', 'stroke-width': 1.5,
        'stroke-dasharray': '6 4', 'stroke-linecap': 'round'
      }));
      const t = el('text', {
        x: VW, y: Math.max(9, y - 4), 'text-anchor': 'end',
        'font-size': 8.5, fill: 'var(--text-3)'
      });
      t.textContent = '日均 ' + (opts.format ? opts.format(opts.avg) : opts.avg);
      svg.appendChild(t);
    }

    // x 轴标签
    (opts.xLabels || []).forEach(i => {
      if (!values[i]) return;
      const t = el('text', {
        x: i * slot + slot / 2, y: H - 5, 'text-anchor': 'middle',
        'font-size': 8.5, fill: 'var(--text-3)'
      });
      t.textContent = values[i].label;
      svg.appendChild(t);
    });

    function showTip(v, i) {
      tip.innerHTML = '<b>' + (opts.format ? opts.format(v.value) : v.value) + '</b>' +
        (v.sub ? ' · ' + v.sub : '');
      const pct = ((i * slot + slot / 2) / VW) * 100;
      tip.style.left = pct + '%';
      tip.style.top = (opts.height ? opts.height * 0.42 : 56) + 'px';
      tip.classList.add('show');
      clearTimeout(showTip._t);
      showTip._t = setTimeout(() => tip.classList.remove('show'), 1800);
    }

    wrap.appendChild(svg);
    wrap.appendChild(tip);

    // 无障碍备用表格
    if (opts.table !== false) {
      const det = document.createElement('details');
      det.style.marginTop = '8px';
      const sum = document.createElement('summary');
      sum.textContent = '查看数据表';
      sum.style.cssText = 'font-size:12px;color:var(--text-3);cursor:pointer';
      const tbl = document.createElement('table');
      tbl.className = 'dtable';
      tbl.innerHTML = '<thead><tr><th>日期</th><th>金额</th></tr></thead><tbody>' +
        values.filter(v => Number(v.value)).map(v =>
          '<tr><td>' + v.label + '</td><td>' +
          (opts.format ? opts.format(v.value) : v.value) + '</td></tr>'
        ).join('') + '</tbody>';
      det.appendChild(sum);
      det.appendChild(tbl);
      wrap.appendChild(det);
    }

    host.appendChild(wrap);
  }

  /**
   * 排行条（单色，直接标签）
   */
  function rankBars(host, opts) {
    host.innerHTML = '';
    const items = (opts.items || []).filter(x => Number(x.value) > 0);
    if (!items.length) {
      host.innerHTML = '<div class="empty" style="padding:14px 0">暂无数据</div>';
      return;
    }
    const max = Math.max(...items.map(x => Number(x.value) || 0));
    const box = document.createElement('div');
    box.className = 'rank';
    items.forEach(it => {
      const pct = Math.max(4, (Number(it.value) / max) * 100);
      const row = document.createElement('div');
      row.className = 'rank-row';
      row.innerHTML = '<span class="n" title="' + it.name + '">' + it.name + '</span>' +
        '<span class="bar"><i style="width:' + pct.toFixed(1) + '%;background:' +
        (opts.color || 'var(--gold)') + '"></i></span>' +
        '<span class="v">' + (opts.format ? opts.format(it.value) : it.value) + '</span>';
      box.appendChild(row);
    });
    host.appendChild(box);
  }

  global.Chart = { barChart, rankBars };
})(window);
