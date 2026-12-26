/* Full-screen workout logger: timer, rest, plate calc, swap, set editing, auto-PR, cursor advance. */
import { state, saveSession, deleteSession, updateCursor, upsertPR, loadSessions } from '../api.js';
import { go } from '../router.js';
import {
  esc, icon, toast, fmtDuration, fmtWeight, todayStr, toNumOrNull, convert,
  startRest, stopRest, openPlates, confirmBox
} from '../ui.js';
import { getProgram, buildWorkout, daysInWeek, e1RM, SBD, LIFT_LABEL } from '../data.js';
import { buildRM } from './common.js';

let log = null;
let tickInterval = null;

function normSaved(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map(function (ex) {
    return {
      name: String(ex.name || '动作'), orig: String(ex.orig || ex.name || '动作'),
      tag: ex.tag || '', lift: ex.lift || null, rest: ex.rest || 120, note: ex.note || '', openSwap: false,
      sets: (Array.isArray(ex.sets) ? ex.sets : []).map(function (s) {
        return { weight: toNumOrNull(s.weight), reps: toNumOrNull(s.reps), rpe: toNumOrNull(s.rpe), done: !!s.done, repsTarget: s.repsTarget || '', free: !!s.free };
      })
    };
  });
}

export function startWorkout(program, week, day) {
  const rm = buildRM(program);
  const w = buildWorkout(program, week, day - 1, rm, state.unit, {});
  log = {
    programId: program.id, programTitle: program.title, week: week, day: day,
    dayTitle: w.dayTitle || ('训练 ' + day), phase: w.phase || '', goal: w.goal || '', unit: state.unit,
    entries: w.exercises.map(function (ex) {
      return {
        name: ex.name, orig: ex.name, tag: ex.tag || '', lift: ex.lift, rest: ex.rest || 120, note: ex.note || '', openSwap: false,
        sets: ex.sets.map(function (s) { return { weight: s.weight, reps: s.reps, repsTarget: s.repsTarget, rpe: s.rpe, done: false, free: !!s.free }; })
      };
    }),
    existingId: null, dateStr: todayStr(), note: '', mode: 'active',
    durationSec: 0, startedAt: Date.now(), startedAtISO: null, finishedAtISO: null
  };
  go('workout');
}

export function editSession(session) {
  const prog = getProgram(session.plan_id);
  log = {
    programId: session.plan_id, programTitle: session.plan_title || (prog ? prog.title : '训练'),
    week: session.week, day: session.day, dayTitle: session.day_title || ('训练 ' + session.day),
    phase: '', goal: '', unit: session.unit || state.unit,
    entries: normSaved(session.entries), existingId: session.id,
    dateStr: session.trained_on || todayStr(), note: session.note || '', mode: 'review',
    durationSec: session.duration_sec || 0, startedAt: 0,
    startedAtISO: session.started_at || null, finishedAtISO: session.finished_at || null
  };
  go('workout');
}

/* ---------------- rendering ---------------- */
function exsHtml() {
  if (!log.entries.length) return '<div class="wk-empty">这个训练日没有可记录的动作。</div>';
  const chips = state.library.map(function (it) {
    return '<button type="button" class="chip" data-act="pick" data-name="' + esc(it.name) + '">' + esc(it.name) + '</button>';
  }).join('');
  let h = '';
  log.entries.forEach(function (ex, i) {
    const replaced = ex.orig && ex.name !== ex.orig;
    h += '<div class="wk-ex" data-ex="' + i + '">' +
      '<div class="wk-ex-head">' +
        '<div class="wk-ex-name"><span class="wk-name">' + esc(ex.name) + '</span>' +
          (ex.tag ? '<span class="tag">' + esc(ex.tag) + '</span>' : '') +
          (replaced ? '<span class="wk-orig">原：' + esc(ex.orig) + ' <button type="button" class="link" data-act="restore" data-ex="' + i + '">换回</button></span>' : '') +
        '</div>' +
        '<div class="wk-ex-tools">' +
          '<button type="button" class="icon-btn" data-act="plate" data-ex="' + i + '" title="配重计算">' + icon('plate') + '</button>' +
          '<button type="button" class="icon-btn swap' + (ex.openSwap ? ' on' : '') + '" data-act="swap" data-ex="' + i + '" title="替换动作">' + icon('swap') + '</button>' +
        '</div>' +
      '</div>';
    if (ex.note) h += '<div class="wk-note">' + esc(ex.note) + '</div>';
    if (ex.openSwap) {
      h += '<div class="swap-panel">' +
        '<div class="swap-title">从动作库选择，替换「' + esc(ex.name) + '」</div>' +
        '<input type="text" class="swap-search" data-ex="' + i + '" placeholder="搜索动作库…" autocomplete="off">' +
        (state.library.length ? '<div class="swap-chips">' + chips + '</div>' : '<div class="swap-empty">动作库为空，可直接输入自定义动作名。</div>') +
        '<div class="swap-custom">' +
          '<input type="text" class="swap-input" data-ex="' + i + '" list="exDL" placeholder="或输入自定义动作名…" maxlength="40">' +
          '<button type="button" class="btn small primary" data-act="custom" data-ex="' + i + '">使用</button>' +
          '<button type="button" class="btn small ghost" data-act="closeswap" data-ex="' + i + '">取消</button>' +
        '</div></div>';
    }
    h += '<div class="wk-sets">' +
      '<div class="wk-set-head"><span>组</span><span>重量(' + esc(log.unit) + ')</span><span>次数</span><span>RPE</span><span>完成</span><span></span></div>';
    ex.sets.forEach(function (s, si) {
      h += '<div class="wk-set' + (s.done ? ' done' : '') + '" data-ex="' + i + '" data-set="' + si + '">' +
        '<span class="ws-idx">' + (si + 1) + '</span>' +
        '<input class="ws-w" data-ex="' + i + '" data-set="' + si + '" type="number" inputmode="decimal" step="0.5" min="0" placeholder="' + (s.weight == null ? '手动' : '') + '" value="' + (s.weight != null ? esc(s.weight) : '') + '">' +
        '<input class="ws-r" data-ex="' + i + '" data-set="' + si + '" type="number" inputmode="numeric" step="1" min="0" placeholder="' + esc(s.repsTarget || '') + '" value="' + (s.reps != null ? esc(s.reps) : '') + '">' +
        '<input class="ws-rpe" data-ex="' + i + '" data-set="' + si + '" type="number" inputmode="decimal" step="0.5" min="1" max="10" placeholder="—" value="' + (s.rpe != null ? esc(s.rpe) : '') + '">' +
        '<label class="ws-check"><input type="checkbox" class="ws-d" data-ex="' + i + '" data-set="' + si + '"' + (s.done ? ' checked' : '') + '></label>' +
        '<button type="button" class="ws-del" data-act="delset" data-ex="' + i + '" data-set="' + si + '" title="删除这组">' + icon('x') + '</button>' +
      '</div>';
    });
    h += '<button type="button" class="add-set" data-act="addset" data-ex="' + i + '">' + icon('plus') + '加一组</button>';
    h += '</div></div>';
  });
  return h;
}

function renderExs() { const el = document.getElementById('wkExs'); if (el) el.innerHTML = exsHtml(); }

function syncInputs() {
  if (!log) return;
  const d = document.getElementById('wkDate'), n = document.getElementById('wkNote');
  if (d) log.dateStr = d.value || log.dateStr;
  if (n) log.note = n.value || '';
  document.querySelectorAll('#wkExs .ws-w').forEach(function (el) { log.entries[+el.dataset.ex].sets[+el.dataset.set].weight = toNumOrNull(el.value); });
  document.querySelectorAll('#wkExs .ws-r').forEach(function (el) { log.entries[+el.dataset.ex].sets[+el.dataset.set].reps = toNumOrNull(el.value); });
  document.querySelectorAll('#wkExs .ws-rpe').forEach(function (el) { log.entries[+el.dataset.ex].sets[+el.dataset.set].rpe = toNumOrNull(el.value); });
}

function collectEntries() {
  return log.entries.map(function (ex) {
    return {
      name: ex.name, orig: ex.orig || ex.name, tag: ex.tag || '', lift: ex.lift || null, rest: ex.rest || null,
      sets: ex.sets.map(function (s) { return { weight: s.weight, reps: s.reps, rpe: s.rpe, done: !!s.done, repsTarget: s.repsTarget || null, free: !!s.free }; })
    };
  });
}

async function detectPRs() {
  const best = {};
  log.entries.forEach(function (ex) {
    if (SBD.indexOf(ex.lift) < 0) return;
    ex.sets.forEach(function (s) {
      if (!s.done || !s.weight || !s.reps) return;
      const e = e1RM(s.weight, s.reps);
      if (e == null) return;
      if (best[ex.lift] == null || e > best[ex.lift]) best[ex.lift] = e;
    });
  });
  const out = [];
  for (const lift of Object.keys(best)) {
    const cur = state.prs[lift];
    const curW = cur ? convert(cur.weight, cur.unit, log.unit) : 0;
    if (best[lift] > curW + 1e-9) {
      const w = Math.round(best[lift] * 2) / 2;
      const r = await upsertPR(lift, w, log.unit, log.dateStr || todayStr());
      if (r && !r.error) out.push(LIFT_LABEL[lift] + ' ' + fmtWeight(w) + log.unit);
    }
  }
  return out;
}

async function finish() {
  if (!log || !state.user) return;
  syncInputs();
  if (!log.entries.length) { toast('没有可记录的动作'); return; }
  const btn = document.querySelector('[data-act="finish"]');
  if (btn) btn.disabled = true;
  const active = log.mode === 'active';
  let dur = log.durationSec || null, startedAt = log.startedAtISO, finishedAt = log.finishedAtISO;
  if (active) {
    dur = Math.max(1, Math.floor((Date.now() - log.startedAt) / 1000));
    startedAt = new Date(log.startedAt).toISOString();
    finishedAt = new Date().toISOString();
  }
  const payload = {
    user_id: state.user.id, plan_id: log.programId, plan_title: log.programTitle,
    week: log.week, day: log.day, day_title: log.dayTitle, trained_on: log.dateStr || todayStr(),
    entries: collectEntries(), note: (log.note || '').trim() || null, unit: log.unit,
    duration_sec: dur, started_at: startedAt, finished_at: finishedAt
  };
  const r = await saveSession(payload);
  if (r && r.error) { toast('保存失败：' + r.error.message); if (btn) btn.disabled = false; return; }
  const newPRs = await detectPRs();
  let completed = false;
  if (active) {
    const prog = getProgram(log.programId);
    if (prog) {
      let nw = log.week, nd = log.day + 1;
      const dw = daysInWeek(prog, nw);
      if (nd > dw) { nw++; nd = 1; }
      if (nw > prog.weeks) { nw = prog.weeks; nd = daysInWeek(prog, nw); completed = true; }
      await updateCursor(nw, nd);
    }
  }
  await loadSessions();
  stopRest(); clearTimer();
  log = null;
  let msg = active ? ('已保存 · 用时 ' + fmtDuration(dur)) : '已保存修改';
  if (newPRs.length) msg += ' · 新 PR：' + newPRs.join('、');
  if (completed) msg += ' · 计划完成！';
  toast(msg);
  go(active ? 'train' : 'history');
}

async function removeSession() {
  if (!log || !log.existingId) return;
  if (!confirmBox('确定删除这次训练记录吗？')) return;
  const r = await deleteSession(log.existingId);
  if (r && r.error) { toast('删除失败：' + r.error.message); return; }
  stopRest(); clearTimer(); log = null;
  toast('已删除记录');
  go('history');
}

function requestClose() {
  if (log && log.mode === 'active') {
    if (!confirmBox('还没保存，确定放弃本次训练吗？')) return;
  }
  const wasReview = log && log.mode === 'review';
  stopRest(); clearTimer(); log = null;
  go(wasReview ? 'history' : 'train');
}

function startTimer() {
  clearTimer();
  const tick = function () {
    const el = document.getElementById('wkTimer');
    if (el && log && log.mode === 'active') el.textContent = fmtDuration(Math.floor((Date.now() - log.startedAt) / 1000));
  };
  tick();
  tickInterval = setInterval(tick, 500);
}
function clearTimer() { if (tickInterval) { clearInterval(tickInterval); tickInterval = null; } }

export const workoutView = {
  render() {
    if (!log) return '<div class="gate"><h2>没有进行中的训练</h2><button class="btn primary" data-act="totrain">去训练</button></div>';
    const active = log.mode === 'active';
    const timerTxt = active ? '00:00' : (log.durationSec ? fmtDuration(log.durationSec) : '—');
    return '<div class="wk">' +
      '<div class="wk-head">' +
        '<button type="button" class="icon-btn" data-act="close" aria-label="关闭">' + icon('x') + '</button>' +
        '<div class="wk-htext">' +
          '<div class="wk-kicker">' + esc(log.programTitle) + ' · 第 ' + log.week + ' 周 · 第 ' + log.day + ' 天</div>' +
          '<h2>' + esc(log.dayTitle) + '</h2>' +
          (log.phase ? '<div class="wk-phase">' + esc(log.phase) + (log.goal && log.goal !== log.phase ? ' · ' + esc(log.goal) : '') + '</div>' : '') +
        '</div>' +
        '<div class="wk-timer' + (active ? ' live' : '') + '"><span id="wkTimer">' + timerTxt + '</span><small>' + (active ? '计时中' : '用时') + '</small></div>' +
      '</div>' +
      '<div class="wk-body">' +
        '<div class="wk-meta">' +
          '<label>日期<input type="date" id="wkDate" value="' + esc(log.dateStr) + '"></label>' +
          '<label class="wk-note-in">备注<input type="text" id="wkNote" maxlength="200" placeholder="状态、睡眠…" value="' + esc(log.note) + '"></label>' +
        '</div>' +
        '<div id="wkExs">' + exsHtml() + '</div>' +
      '</div>' +
      '<div class="wk-foot">' +
        '<span class="wk-hint">' + (active ? '做完一组打勾 → 自动休息计时' : '修改后点保存') + '</span>' +
        (log.existingId ? '<button type="button" class="btn danger" data-act="delete">删除</button>' : '') +
        '<button type="button" class="btn ghost" data-act="close">' + (active ? '放弃' : '关闭') + '</button>' +
        '<button type="button" class="btn primary" data-act="finish">' + (active ? '完成并保存' : '保存修改') + '</button>' +
      '</div>' +
    '</div>';
  },
  mount(root) {
    if (!log) {
      root.addEventListener('click', function (e) { if (e.target.closest('[data-act="totrain"]')) go('train'); });
      return;
    }
    if (log.mode === 'active') startTimer();

    root.addEventListener('input', function (e) {
      const t = e.target;
      if (t.id === 'wkDate') { log.dateStr = t.value; return; }
      if (t.id === 'wkNote') { log.note = t.value; return; }
      if (t.classList.contains('swap-search')) {
        const panel = t.closest('.swap-panel'), kw = (t.value || '').trim().toLowerCase();
        if (panel) panel.querySelectorAll('.swap-chips .chip').forEach(function (ch) {
          ch.style.display = (!kw || (ch.dataset.name || '').toLowerCase().indexOf(kw) >= 0) ? '' : 'none';
        });
        return;
      }
      if (!t.dataset || t.dataset.ex == null || !log) return;
      const s = log.entries[+t.dataset.ex].sets[+t.dataset.set];
      if (t.classList.contains('ws-w')) s.weight = toNumOrNull(t.value);
      else if (t.classList.contains('ws-r')) s.reps = toNumOrNull(t.value);
      else if (t.classList.contains('ws-rpe')) s.rpe = toNumOrNull(t.value);
    });

    root.addEventListener('change', function (e) {
      const t = e.target;
      if (t.classList.contains('ws-d') && log) {
        const ex = log.entries[+t.dataset.ex], s = ex.sets[+t.dataset.set];
        s.done = t.checked;
        const row = t.closest('.wk-set'); if (row) row.classList.toggle('done', t.checked);
        if (t.checked && log.mode === 'active') startRest(ex.rest || 120);
      }
    });

    root.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-act]');
      if (!btn || !log) return;
      const act = btn.dataset.act;
      const i = btn.dataset.ex != null ? +btn.dataset.ex : null;
      if (act === 'close') { requestClose(); return; }
      if (act === 'finish') { finish(); return; }
      if (act === 'delete') { removeSession(); return; }
      if (act === 'plate') {
        const ex = log.entries[i];
        let w = null; ex.sets.forEach(function (s) { if (w == null && s.weight != null) w = s.weight; });
        openPlates(w, log.unit); return;
      }
      syncInputs();
      if (act === 'swap') {
        log.entries.forEach(function (x, j) { x.openSwap = (j === i) ? !x.openSwap : false; });
        renderExs();
        if (log.entries[i].openSwap) { const inp = document.querySelector('#wkExs .wk-ex[data-ex="' + i + '"] .swap-search'); if (inp) setTimeout(function () { inp.focus(); }, 30); }
      } else if (act === 'pick') {
        log.entries[i].name = btn.dataset.name; log.entries[i].openSwap = false; renderExs();
      } else if (act === 'restore') {
        log.entries[i].name = log.entries[i].orig; log.entries[i].openSwap = false; renderExs();
      } else if (act === 'closeswap') {
        log.entries[i].openSwap = false; renderExs();
      } else if (act === 'custom') {
        const inp = document.querySelector('#wkExs .wk-ex[data-ex="' + i + '"] .swap-input');
        const v = inp ? inp.value.trim() : '';
        if (!v) { if (inp) inp.focus(); return; }
        log.entries[i].name = v; log.entries[i].openSwap = false; renderExs();
      } else if (act === 'addset') {
        const sets = log.entries[i].sets, last = sets[sets.length - 1];
        sets.push({ weight: last ? last.weight : null, reps: last ? last.reps : null, repsTarget: last ? last.repsTarget : '', rpe: last ? last.rpe : null, done: false, free: last ? last.free : false });
        renderExs();
      } else if (act === 'delset') {
        const si = +btn.dataset.set; log.entries[i].sets.splice(si, 1); renderExs();
      }
    });
  },
  unmount() { clearTimer(); stopRest(); }
};