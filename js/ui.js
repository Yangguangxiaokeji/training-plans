/* Shared UI helpers: formatting, icons, toast, dialogs, unit conversion, plate calc, rest timer. */
export function $(s, r) { return (r || document).querySelector(s); }
export function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
export function pad2(n) { return n < 10 ? '0' + n : '' + n; }
export function todayStr() { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
export function toNumOrNull(v) {
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : parseFloat(v);
  return isFinite(n) ? Math.round(n * 100) / 100 : null;
}
export function fmtDuration(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h > 0 ? (h + ':' + pad2(m) + ':' + pad2(s)) : (pad2(m) + ':' + pad2(s));
}
export function fmtDate(d) {
  if (!d) return '';
  const s = String(d).slice(0, 10);
  const p = s.split('-');
  return p.length === 3 ? (p[0] + '/' + p[1] + '/' + p[2]) : s;
}
export function fmtWeight(w) {
  if (w == null || !isFinite(w)) return '—';
  return (Math.round(w * 100) / 100).toString();
}

/* ---------------- unit conversion ---------------- */
const LB = 2.2046226218;
export function convert(w, from, to) {
  if (w == null || !isFinite(w)) return null;
  if (from === to) return w;
  return from === 'kg' ? w * LB : w / LB;
}
export function step(unit) { return unit === 'lbs' ? 5 : 2.5; }
export function roundStep(x, unit) { const s = step(unit); return Math.round(x / s + 1e-9) * s; }

/* ---------------- icons ---------------- */
const ICONS = {
  plan: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  train: '<path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/>',
  history: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  me: '<circle cx="12" cy="8" r="3.6"/><path d="M5.5 20c.8-3.6 3.4-5.4 6.5-5.4s5.7 1.8 6.5 5.4"/>',
  swap: '<path d="M7 8h11l-3-3M17 16H6l3 3"/>',
  plate: '<path d="M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  edit: '<path d="M4 20h4l10-10-4-4L4 16v4zM13.5 6.5l4 4"/>',
  trash: '<path d="M5 7h14M10 7V5h4v2M8 7l1 13h6l1-13"/>',
  left: '<path d="M14 6l-6 6 6 6"/>',
  right: '<path d="M10 6l6 6-6 6"/>',
  logout: '<path d="M14 4h4a1 1 0 011 1v14a1 1 0 01-1 1h-4M9 8l-4 4 4 4M5 12h11"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 01-8 0V4zM8 5H5v2a3 3 0 003 3M16 5h3v2a3 3 0 01-3 3M12 13v4M9 20h6M10 17h4"/>',
  scale: '<path d="M12 4v3M7 7h10l3 12H4L7 7z"/><circle cx="12" cy="13" r="2.5"/>'
};
export function icon(name, cls) {
  const p = ICONS[name] || '';
  return '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
}

/* ---------------- toast ---------------- */
let toastTimer = null;
export function toast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2800);
}

/* ---------------- dialogs ---------------- */
export function showModal(d) {
  if (!d) return;
  if (typeof d.showModal === 'function') { if (!d.open) { try { d.showModal(); } catch (e) {} } }
  else d.setAttribute('open', '');
}
export function hideModal(d) {
  if (!d) return;
  if (typeof d.close === 'function') { if (d.open) { try { d.close(); } catch (e) {} } }
  else d.removeAttribute('open');
}
export function confirmBox(msg) { return window.confirm(msg); }

/* ---------------- rest timer ---------------- */
let restInterval = null, restLeft = 0, restTotal = 0;
export function startRest(seconds) {
  const bar = document.getElementById('restBar');
  if (!bar) return;
  restTotal = Math.max(5, Math.round(seconds || 90));
  restLeft = restTotal;
  bar.hidden = false;
  paintRest();
  if (restInterval) clearInterval(restInterval);
  restInterval = setInterval(function () {
    restLeft--;
    if (restLeft <= 0) { stopRest(); if (navigator.vibrate) { try { navigator.vibrate(200); } catch (e) {} } return; }
    paintRest();
  }, 1000);
}
export function addRest(sec) { if (restInterval) { restLeft += sec; restTotal += sec; paintRest(); } }
export function stopRest() {
  if (restInterval) { clearInterval(restInterval); restInterval = null; }
  const bar = document.getElementById('restBar');
  if (bar) bar.hidden = true;
}
function paintRest() {
  const num = document.getElementById('restNum');
  const fill = document.getElementById('restFill');
  if (num) num.textContent = fmtDuration(restLeft);
  if (fill) fill.style.width = (restTotal ? (restLeft / restTotal * 100) : 0) + '%';
}
export function bindRest() {
  const skip = document.getElementById('restSkip');
  const plus = document.getElementById('restPlus');
  if (skip) skip.addEventListener('click', stopRest);
  if (plus) plus.addEventListener('click', function () { addRest(15); });
}

/* ---------------- plate calculator ---------------- */
const PLATES_KG = [25, 20, 15, 10, 5, 2.5, 1.25, 0.5];
const PLATES_LB = [45, 35, 25, 10, 5, 2.5];
export function openPlates(weight, unit) {
  const dlg = document.getElementById('plateDialog');
  if (!dlg) return;
  unit = unit || 'kg';
  const plates = unit === 'lbs' ? PLATES_LB : PLATES_KG;
  const bars = unit === 'lbs' ? [45, 35] : [20, 15, 10];
  let target = (weight != null && isFinite(weight)) ? weight : (unit === 'lbs' ? 135 : 60);
  let bar = bars[0];
  function calc() {
    let perSide = (target - bar) / 2;
    const used = [];
    if (perSide < 0) perSide = 0;
    let rem = perSide;
    plates.forEach(function (p) {
      let n = Math.floor(rem / p + 1e-9);
      if (n > 0) { used.push({ p, n }); rem = Math.round((rem - n * p) * 1000) / 1000; }
    });
    const loaded = bar + 2 * (perSide - rem);
    let html = '<div class="pl-summary">每侧 ' + fmtWeight(perSide) + ' ' + unit + ' · 实际 ' + fmtWeight(loaded) + ' ' + unit + (rem > 0.001 ? ' · 差 ' + fmtWeight(rem) : '') + '</div>';
    if (!used.length) html += '<div class="pl-empty">空杆即可</div>';
    else html += '<div class="pl-list">' + used.map(function (u) {
      return '<div class="pl-row"><span class="pl-plate">' + u.p + '</span><span class="pl-x">× ' + u.n + '</span><span class="pl-side">每侧</span></div>';
    }).join('') + '</div>';
    document.getElementById('plResult').innerHTML = html;
  }
  dlg.innerHTML =
    '<div class="dlg-inner">' +
      '<div class="dlg-head"><h3>配重计算</h3><button type="button" class="icon-btn" id="plClose">' + icon('x') + '</button></div>' +
      '<div class="dlg-body">' +
        '<div class="pl-controls">' +
          '<label>目标重量<input id="plWeight" type="number" inputmode="decimal" step="0.5" min="0" value="' + target + '"><span>' + unit + '</span></label>' +
          '<label>杆重<select id="plBar">' + bars.map(function (b) { return '<option value="' + b + '"' + (b === bar ? ' selected' : '') + '>' + b + ' ' + unit + '</option>'; }).join('') + '</select></label>' +
        '</div>' +
        '<div id="plResult"></div>' +
      '</div>' +
    '</div>';
  showModal(dlg);
  calc();
  document.getElementById('plClose').addEventListener('click', function () { hideModal(dlg); });
  document.getElementById('plWeight').addEventListener('input', function (e) { target = parseFloat(e.target.value) || 0; calc(); });
  document.getElementById('plBar').addEventListener('change', function (e) { bar = parseFloat(e.target.value); calc(); });
  dlg.addEventListener('click', function (e) { if (e.target === dlg) hideModal(dlg); });
}