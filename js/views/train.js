/* Train tab: current program day, schedule navigation, start workout. */
import { state, updateCursor } from '../api.js';
import { go, refresh } from '../router.js';
import { esc, icon, toast, confirmBox, fmtWeight } from '../ui.js';
import { getProgram, buildWorkout, daysInWeek } from '../data.js';
import { loginGate, fireLogin, buildRM, doneDays } from './common.js';
import { startWorkout } from './workout.js';

function dayTitle(p, week, d) {
  if (p.type === 'linear') { const x = p.data.days[d - 1]; return x ? x.name : ('训练 ' + d); }
  const wk = p.data.weeks[week - 1]; const x = wk && wk.days[d - 1]; return x ? x.title : ('训练 ' + d);
}
function setChip(s) {
  const w = s.weight != null ? fmtWeight(s.weight) : (s.rpe != null ? 'RPE' + s.rpe : '手动');
  const r = s.repsTarget || s.reps || '';
  return '<span class="pv-set">' + esc(w) + '×' + esc(r) + '</span>';
}

export const trainView = {
  render() {
    if (!state.user) return loginGate('登录后开始训练');
    const cur = state.program;
    if (!cur) {
      return '<div class="gate">' + '<div class="gate-ic">' + icon('train') + '</div>' +
        '<h2>还没有进行中的计划</h2><p>从计划库选择一个力量举模板，这里会显示你当前训练日的安排。</p>' +
        '<button class="btn primary" data-act="go-plan">去选择计划</button></div>';
    }
    const p = getProgram(cur.program_id);
    if (!p) {
      return '<div class="gate"><h2>计划数据缺失</h2><p>请重新选择一个计划。</p><button class="btn primary" data-act="go-plan">去选择计划</button></div>';
    }
    const week = cur.week, day = cur.day, dw = daysInWeek(p, week);
    const rm = buildRM(p);
    const w = buildWorkout(p, week, day - 1, rm, state.unit, {});
    const done = doneDays(p.id);
    const completed = week >= p.weeks && day >= dw && done[week + '|' + day];

    let dayChips = '';
    for (let d = 1; d <= dw; d++) {
      const cls = (d === day ? ' active' : '') + (done[week + '|' + d] ? ' done' : '');
      dayChips += '<button class="day-chip' + cls + '" data-act="pickday" data-day="' + d + '">' +
        '<span class="dc-num">' + (done[week + '|' + d] ? icon('check') : 'D' + d) + '</span>' +
        '<span class="dc-title">' + esc(dayTitle(p, week, d)) + '</span></button>';
    }

    let preview = '';
    w.exercises.forEach(function (ex) {
      preview += '<div class="pv-ex">' +
        '<div class="pv-head"><span class="pv-name">' + esc(ex.name) + '</span>' + (ex.tag ? '<span class="tag">' + esc(ex.tag) + '</span>' : '') + '</div>' +
        '<div class="pv-sets">' + ex.sets.map(function (s) { return setChip(s, state.unit); }).join('') + '</div>' +
        (ex.note ? '<div class="pv-note">' + esc(ex.note) + '</div>' : '') +
      '</div>';
    });

    return '<div class="train-hero" style="--accent:' + p.accent + '">' +
        '<div class="th-row"><div><div class="th-prog">' + esc(p.title) + '</div>' +
          '<h1>第 ' + week + ' 周 · 第 ' + day + ' 天</h1>' +
          '<div class="th-day">' + esc(w.dayTitle || dayTitle(p, week, day)) + (w.phase ? ' · ' + esc(w.phase) : '') + '</div></div>' +
          '<button class="icon-btn" data-act="detail" title="完整计划">' + icon('plan') + '</button></div>' +
        '<div class="week-stepper">' +
          '<button class="icon-btn" data-act="week-prev"' + (week <= 1 ? ' disabled' : '') + '>' + icon('left') + '</button>' +
          '<span class="ws-label">第 ' + week + ' / ' + p.weeks + ' 周</span>' +
          '<button class="icon-btn" data-act="week-next"' + (week >= p.weeks ? ' disabled' : '') + '>' + icon('right') + '</button>' +
        '</div>' +
        '<div class="day-chips">' + dayChips + '</div>' +
      '</div>' +
      (completed ? '<div class="done-banner">' + icon('trophy') + '<span>本计划已完成！更新 1RM 后可重新开始，或查看历史记录。</span>' +
        '<button class="btn small" data-act="restart">重新开始</button></div>' : '') +
      '<div class="section-title">今日安排 <span class="st-unit">单位 ' + esc(state.unit) + '</span></div>' +
      '<div class="preview">' + (preview || '<div class="wk-empty">这一天没有动作。</div>') + '</div>' +
      '<button class="btn primary big start-btn" data-act="start">' + icon('train') + '开始训练</button>' +
      '<div class="train-links"><button class="link" data-act="go-plan">切换计划</button><button class="link" data-act="go-history">训练记录</button></div>';
  },
  mount(root) {
    root.addEventListener('click', async function (e) {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === 'login') { fireLogin(); return; }
      if (act === 'go-plan') { go('plan'); return; }
      if (act === 'go-history') { go('history'); return; }
      const cur = state.program; if (!cur) return;
      const p = getProgram(cur.program_id); if (!p) return;
      if (act === 'detail') { go('program/' + p.id); return; }
      if (act === 'start') { startWorkout(p, cur.week, cur.day); return; }
      if (act === 'restart') {
        if (!confirmBox('重新开始本计划？进度将回到第 1 周第 1 天（历史记录保留）。')) return;
        await updateCursor(1, 1); toast('已重新开始'); refresh(); return;
      }
      if (act === 'pickday') { await updateCursor(cur.week, +btn.dataset.day); refresh(); return; }
      if (act === 'week-prev' || act === 'week-next') {
        let nw = cur.week + (act === 'week-next' ? 1 : -1);
        nw = Math.max(1, Math.min(p.weeks, nw));
        const nd = Math.min(cur.day, daysInWeek(p, nw));
        await updateCursor(nw, nd); refresh(); return;
      }
    });
  }
};