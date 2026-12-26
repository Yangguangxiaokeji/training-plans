/* History tab: session list + session detail (view / edit / delete). No analytics. */
import { state, deleteSession } from '../api.js';
import { go } from '../router.js';
import { esc, icon, fmtDate, fmtDuration, fmtWeight, confirmBox, toast } from '../ui.js';
import { loginGate, fireLogin, backBtn, bindBack } from './common.js';
import { editSession } from './workout.js';

function summary(s) {
  let done = 0, vol = 0;
  (s.entries || []).forEach(function (ex) {
    (ex.sets || []).forEach(function (st) {
      if (st.done) { done++; if (st.weight && st.reps) vol += st.weight * st.reps; }
    });
  });
  return { done, vol };
}

export const historyView = {
  render() {
    if (!state.user) return loginGate('登录后查看训练记录');
    const list = state.sessions;
    let html = '<div class="page-head"><h1>训练记录</h1><p>共 ' + list.length + ' 次训练 · 点击查看 / 编辑 / 删除</p></div>';
    if (!list.length) {
      return html + '<div class="gate"><div class="gate-ic">' + icon('history') + '</div><h2>还没有记录</h2><p>完成一次训练后，记录会出现在这里。</p><button class="btn primary" data-act="go-train">去训练</button></div>';
    }
    html += '<div class="hist-list">';
    list.forEach(function (s) {
      const sm = summary(s);
      html += '<button class="hist-row" data-id="' + s.id + '">' +
        '<div class="hr-date"><span class="hr-d">' + esc(fmtDate(s.trained_on)) + '</span>' +
          (s.duration_sec ? '<span class="hr-dur">' + icon('history') + fmtDuration(s.duration_sec) + '</span>' : '') + '</div>' +
        '<div class="hr-main"><strong>' + esc(s.plan_title || s.plan_id) + '</strong>' +
          '<span class="hr-sub">第 ' + s.week + ' 周 · 第 ' + s.day + ' 天 · ' + esc(s.day_title || '') + '</span>' +
          '<span class="hr-meta">完成 ' + sm.done + ' 组' + (sm.vol ? ' · 总量 ' + fmtWeight(Math.round(sm.vol)) + ' ' + esc(s.unit || 'kg') : '') + '</span>' +
          (s.note ? '<span class="hr-note">' + esc(s.note) + '</span>' : '') + '</div>' +
        icon('right', 'hr-arrow') +
      '</button>';
    });
    return html + '</div>';
  },
  mount(root) {
    root.addEventListener('click', function (e) {
      if (e.target.closest('[data-act="login"]')) { fireLogin(); return; }
      if (e.target.closest('[data-act="go-train"]')) { go('train'); return; }
      const row = e.target.closest('.hist-row');
      if (row) go('session/' + row.dataset.id);
    });
  }
};

export const sessionView = {
  render(params) {
    const s = state.sessions.find(function (x) { return x.id === params[0]; });
    if (!s) return backBtn('history', '训练记录') + '<div class="gate"><h2>记录不存在或已删除</h2></div>';
    const sm = summary(s);
    let exs = '';
    (s.entries || []).forEach(function (ex) {
      const replaced = ex.orig && ex.name !== ex.orig;
      let rows = '';
      (ex.sets || []).forEach(function (st, i) {
        rows += '<div class="sd-set' + (st.done ? ' done' : '') + '">' +
          '<span class="sd-idx">' + (i + 1) + '</span>' +
          '<span class="sd-w">' + (st.weight != null ? fmtWeight(st.weight) + ' ' + esc(s.unit || 'kg') : '—') + '</span>' +
          '<span class="sd-r">× ' + (st.reps != null ? esc(st.reps) : '—') + '</span>' +
          '<span class="sd-rpe">' + (st.rpe != null ? '@' + esc(st.rpe) : '') + '</span>' +
          '<span class="sd-done">' + (st.done ? icon('check') : '') + '</span></div>';
      });
      exs += '<div class="sd-ex"><div class="sd-ex-head"><span class="sd-name">' + esc(ex.name) + '</span>' +
        (ex.tag ? '<span class="tag">' + esc(ex.tag) + '</span>' : '') +
        (replaced ? '<span class="sd-orig">原：' + esc(ex.orig) + '</span>' : '') + '</div>' +
        '<div class="sd-sets">' + rows + '</div></div>';
    });
    return backBtn('history', '训练记录') +
      '<div class="sd-hero">' +
        '<div class="sd-date">' + esc(fmtDate(s.trained_on)) + '</div>' +
        '<h1>' + esc(s.plan_title || s.plan_id) + '</h1>' +
        '<div class="sd-sub">第 ' + s.week + ' 周 · 第 ' + s.day + ' 天 · ' + esc(s.day_title || '') + '</div>' +
        '<div class="sd-meta">' +
          (s.duration_sec ? '<span>' + icon('history') + '用时 ' + fmtDuration(s.duration_sec) + '</span>' : '') +
          '<span>' + icon('check') + '完成 ' + sm.done + ' 组</span>' +
          '<span>单位 ' + esc(s.unit || 'kg') + '</span>' +
        '</div>' +
        (s.note ? '<div class="sd-note">' + esc(s.note) + '</div>' : '') +
      '</div>' +
      '<div class="sd-actions"><button class="btn primary" data-act="edit">' + icon('edit') + '编辑</button>' +
        '<button class="btn danger" data-act="delete">' + icon('trash') + '删除</button></div>' +
      '<div class="section-title">动作明细</div>' + exs;
  },
  mount(root, params) {
    bindBack(root);
    root.addEventListener('click', async function (e) {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const s = state.sessions.find(function (x) { return x.id === params[0]; });
      if (!s) return;
      if (btn.dataset.act === 'edit') { editSession(s); return; }
      if (btn.dataset.act === 'delete') {
        if (!confirmBox('确定删除这次训练记录吗？')) return;
        const r = await deleteSession(s.id);
        if (r && r.error) { toast('删除失败：' + r.error.message); return; }
        toast('已删除记录'); go('history');
      }
    });
  }
};