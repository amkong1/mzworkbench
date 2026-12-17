/* ===== UI 工具：格式化 / 弹层 / 提示 ===== */
(function (global) {
  'use strict';

  const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function todayStr(d) {
    const t = d || new Date();
    return t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate());
  }

  function parseDate(str) {
    if (!str) return null;
    const p = String(str).split('-').map(Number);
    return new Date(p[0], (p[1] || 1) - 1, p[2] || 1);
  }

  function weekday(str) {
    const d = parseDate(str);
    return d ? WEEK[d.getDay()] : '';
  }

  function monthKey(str) { return str ? String(str).slice(0, 7) : todayStr().slice(0, 7); }

  function monthLabel(ym) {
    const p = String(ym).split('-');
    return p[0] + '年' + Number(p[1]) + '月';
  }

  function shiftMonth(ym, delta) {
    const p = String(ym).split('-').map(Number);
    const d = new Date(p[0], p[1] - 1 + delta, 1);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  }

  function daysInMonth(ym) {
    const p = String(ym).split('-').map(Number);
    return new Date(p[0], p[1], 0).getDate();
  }

  function money(n, opts) {
    const v = Number(n) || 0;
    const sign = opts && opts.sign && v > 0 ? '+' : '';
    const abs = Math.abs(v);
    const fixed = abs % 1 === 0 ? String(abs) : abs.toFixed(2).replace(/0$/, '');
    const withComma = fixed.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return sign + (v < 0 ? '-' : '') + '¥' + withComma;
  }

  function num(n) {
    const v = Number(n) || 0;
    return v % 1 === 0 ? String(v) : v.toFixed(2);
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function relativeDay(str) {
    const t = todayStr();
    if (str === t) return '今天';
    const d = parseDate(str);
    const n = parseDate(t);
    const diff = Math.round((d - n) / 86400000);
    if (diff === 1) return '明天';
    if (diff === 2) return '后天';
    if (diff === -1) return '昨天';
    return weekday(str);
  }

  function timeText(t) {
    if (!t) return '';
    const [h, m] = String(t).split(':').map(Number);
    const ap = h < 12 ? '上午' : h < 18 ? '下午' : '晚上';
    const hh = h === 0 ? 12 : (h > 12 ? h - 12 : h);
    return ap + ' ' + hh + ':' + pad(m || 0);
  }

  /* ---------- toast ---------- */
  let toastTimer = null;
  function toast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1900);
  }

  /* ---------- 底部弹层 ---------- */
  let openCount = 0;
  function openSheet(opts) {
    const root = document.getElementById('sheet-root');
    const mask = document.createElement('div');
    mask.className = 'sheet-mask';
    const sheet = document.createElement('div');
    sheet.className = 'sheet';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.innerHTML = '<div class="sheet-grip"></div>' +
      (opts.title ? '<h3>' + esc(opts.title) + '</h3>' : '') +
      '<div class="sheet-body"></div>';

    const body = sheet.querySelector('.sheet-body');
    if (typeof opts.content === 'string') body.innerHTML = opts.content;
    else if (opts.content) body.appendChild(opts.content);

    if (opts.footer !== false) {
      const foot = document.createElement('div');
      foot.className = 'sheet-foot';
      const cancel = document.createElement('button');
      cancel.className = 'btn ghost';
      cancel.textContent = opts.cancelText || '取消';
      cancel.onclick = () => close();
      const ok = document.createElement('button');
      ok.className = 'btn primary';
      ok.textContent = opts.okText || '保存';
      ok.onclick = () => {
        if (opts.onOk) {
          const r = opts.onOk({ close, sheet, body });
          if (r === false) return;
        }
        close();
      };
      foot.appendChild(cancel);
      foot.appendChild(ok);
      sheet.appendChild(foot);
    }

    mask.appendChild(sheet);
    root.appendChild(mask);
    openCount++;
    document.body.style.overflow = 'hidden';

    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      mask.style.opacity = '0';
      mask.style.transition = 'opacity .15s';
      setTimeout(() => mask.remove(), 150);
      openCount = Math.max(0, openCount - 1);
      if (openCount === 0) document.body.style.overflow = '';
      if (opts.onClose) opts.onClose();
    }

    mask.addEventListener('click', e => { if (e.target === mask) close(); });
    mask.addEventListener('touchmove', e => {
      if (e.target === mask) e.preventDefault();
    }, { passive: false });

    if (opts.onMount) opts.onMount({ sheet, body, close });
    setTimeout(() => {
      const first = sheet.querySelector('input:not([type=hidden]), textarea, select');
      if (first && global.innerWidth > 640) first.focus({ preventScroll: true });
    }, 120);

    return { close, sheet, body };
  }

  function confirmDialog(opts) {
    return new Promise(resolve => {
      let done = false;
      const s = openSheet({
        title: opts.title || '确认操作',
        content: '<p style="color:var(--text-2);font-size:14px;line-height:1.6">' +
          esc(opts.message || '') + '</p>',
        okText: opts.okText || '确定',
        cancelText: opts.cancelText || '取消',
        onOk: () => { done = true; resolve(true); },
        onClose: () => { if (!done) resolve(false); }
      });
      if (opts.danger) {
        const ok = s.sheet.querySelector('.sheet-foot .btn.primary');
        if (ok) ok.classList.add('danger');
      }
    });
  }

  /* 表单字段辅助 */
  function field(label, innerHTML) {
    return '<div class="field"><label>' + esc(label) + '</label>' + innerHTML + '</div>';
  }

  function optionsHTML(list, selected) {
    return list.map(v => '<option value="' + esc(v) + '"' +
      (v === selected ? ' selected' : '') + '>' + esc(v) + '</option>').join('');
  }

  function val(body, sel) {
    const el = body.querySelector(sel);
    return el ? el.value.trim() : '';
  }

  global.UI = {
    pad, todayStr, parseDate, weekday, monthKey, monthLabel, shiftMonth, daysInMonth,
    money, num, esc, relativeDay, timeText, toast, openSheet, confirmDialog,
    field, optionsHTML, val, WEEK
  };
})(window);
