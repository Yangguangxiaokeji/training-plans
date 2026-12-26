/* Plan tab: program library list + program detail. */
import { state } from '../api.js';
import { go } from '../router.js';
import { esc, icon } from '../ui.js';
import { listPrograms, getProgram, LIFT_LABEL } from '../data.js';
import { loginGate, fireLogin, startProgram, backBtn, bindBack } from './common.js';

function programCard(p, cur) {
  const active = cur && cur.program_id === p.id;
  return '<article class="prog-card" data-id="' + p.id + '" style="--accent:' + p.accent + '">' +
    '<div class="pc-accent"></div>' +
    '<div class="pc-body">' +
      '<div class="pc-top"><h3>' + esc(p.title) + '</h3><span class="level">' + esc(p.level) + '</span></div>' +
      '<div class="pc-sub">' + esc(p.subtitle) + '</div>' +
      '<div class="pc-tags">' + p.tags.map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') + '</div>' +
      '<p class="pc-desc">' + esc(p.desc) + '</p>' +
      '<div class="pc-meta">' + icon('history') + '<span>' + p.weeks + ' 周 · ' + p.daysPerWeek + ' 天/周</span></div>' +
    '</div>' +
    '<div class="pc-foot">' +
      '<button class="btn ghost" data-action="detail" data-id="' + p.id + '">详情</button>' +
      (active
        ? '<button class="btn primary" data-action="continue">当前计划 ✓</button>'
        : '<button class="btn primary" data-action="start" data-id="' + p.id + '">开始此计划</button>') +
    '</div>' +
  '</article>';
}

export const planView = {
  render() {
    const cur = state.program;
    let html = '<div class="page-head"><h1>计划库</h1><p>选择一个力量举模板开始训练，重量按你的 1RM 自动预填。</p></div>';
    if (!state.user) {
      html += '<div class="hint-card">' + icon('me') + '<span>登录后即可选择计划、记录训练并同步进度。</span><button class="btn small primary" data-action="login">登录 / 注册</button></div>';
    } else if (cur) {
      const p = getProgram(cur.program_id);
      if (p) html += '<div class="active-banner" style="--accent:' + p.accent + '">' +
        '<div class="ab-text"><span class="ab-label">当前计划</span><strong>' + esc(p.title) + '</strong><span class="ab-meta">第 ' + cur.week + ' 周 · 第 ' + cur.day + ' 天</span></div>' +
        '<button class="btn primary" data-action="continue">继续训练</button></div>';
    }
    html += '<div class="prog-grid">' + listPrograms().map(function (p) { return programCard(p, cur); }).join('') + '</div>';
    return html;
  },
  mount(root) {
    root.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-action]');
      if (btn) {
        const act = btn.dataset.action, id = btn.dataset.id;
        if (act === 'login') { fireLogin(); return; }
        if (act === 'continue') { go('train'); return; }
        if (act === 'detail') { go('program/' + id); return; }
        if (act === 'start') { const p = getProgram(id); if (p) startProgram(p); return; }
        return;
      }
      const card = e.target.closest('.prog-card');
      if (card) go('program/' + card.dataset.id);
    });
  }
};

function scheduleOverview(p) {
  if (p.type === 'linear') {
    const days = p.data.days;
    const incNote = p.incPer === 'workout' ? '每次训练成功后 +2.5kg（按训练次数自动递增）' : '每周 +2.5kg（线性递增）';
    let h = '<div class="ov-note">' + icon('train') + '<span>' + incNote + ' · 每周训练日相同</span></div><div class="ov-days">';
    days.forEach(function (d, i) {
      h += '<div class="ov-day"><span class="ov-dnum">D' + (i + 1) + '</span><div><strong>' + esc(d.name) + '</strong>' +
        '<span class="ov-sub">' + esc(d.sub || '') + (d.tag ? ' · ' + esc(d.tag) : '') + '</span>' +
        '<span class="ov-ex">' + d.items.map(function (it) { return esc(it.name); }).join(' / ') + '</span></div></div>';
    });
    return h + '</div>';
  }
  let h = '<div class="ov-weeks">';
  p.data.weeks.forEach(function (w) {
    h += '<div class="ov-week"><div class="ov-whead"><span class="ov-wnum">第 ' + w.week + ' 周</span>' +
      (w.phase ? '<span class="ov-phase">' + esc(w.phase) + '</span>' : '') + '</div><div class="ov-wdays">' +
      w.days.map(function (d, i) { return '<span class="ov-chip">D' + (i + 1) + ' ' + esc(d.title) + '</span>'; }).join('') +
      '</div></div>';
  });
  return h + '</div>';
}

export const programView = {
  render(params) {
    const p = getProgram(params[0]);
    if (!p) return '<div class="gate"><h2>未找到该计划</h2><button class="btn primary" data-action="back" data-to="plan">返回计划库</button></div>';
    const cur = state.program;
    const active = cur && cur.program_id === p.id;
    const rm = (p.data.defaults && p.data.defaults.rm) || {};
    const rmTxt = ['sq', 'bn', 'dl'].filter(function (l) { return rm[l] != null; })
      .map(function (l) { return LIFT_LABEL[l] + ' ' + rm[l] + 'kg'; }).join(' · ');
    return backBtn('plan', '计划库') +
      '<div class="detail-hero" style="--accent:' + p.accent + '">' +
        '<div class="dh-top"><h1>' + esc(p.title) + '</h1><span class="level">' + esc(p.level) + '</span></div>' +
        '<div class="dh-sub">' + esc(p.subtitle) + '</div>' +
        '<div class="pc-tags">' + p.tags.map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('') + '</div>' +
        '<p class="dh-desc">' + esc(p.desc) + '</p>' +
        '<div class="dh-meta">' +
          '<span>' + icon('history') + p.weeks + ' 周</span>' +
          '<span>' + icon('train') + p.daysPerWeek + ' 天/周</span>' +
          '<span>' + (p.type === 'linear' ? '线性递增' : '百分比波浪') + '</span>' +
        '</div>' +
        (rmTxt ? '<div class="dh-rm">建议起始 1RM（可在「我的」修改）：' + esc(rmTxt) + '</div>' : '') +
        '<button class="btn primary big" data-action="' + (active ? 'continue' : 'start') + '" data-id="' + p.id + '">' +
          (active ? '继续训练 ✓' : '开始此计划') + '</button>' +
      '</div>' +
      '<div class="section-title">训练安排</div>' + scheduleOverview(p);
  },
  mount(root) {
    bindBack(root);
    root.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      if (btn.dataset.action === 'continue') { go('train'); return; }
      if (btn.dataset.action === 'start') { const p = getProgram(btn.dataset.id); if (p) startProgram(p); }
    });
  }
};