/* Me tab: profile, unit, bodyweight (current + history), SBD PRs, admin library entry. */
import { state, setUnit, addBodyweight, deleteBodyweight, upsertPR } from '../api.js';
import { go, refresh } from '../router.js';
import { esc, icon, fmtDate, fmtWeight, convert, todayStr, toast, confirmBox, toNumOrNull } from '../ui.js';
import { SBD, LIFT_LABEL } from '../data.js';
import { loginGate, fireLogin } from './common.js';

let editingLift = null;

function prCard(lift) {
  const pr = state.prs[lift];
  const w = pr ? convert(pr.weight, pr.unit, state.unit) : null;
  if (editingLift === lift) {
    return '<div class="pr-card editing" style="--accent:var(--blue)">' +
      '<div class="pr-lift">' + esc(LIFT_LABEL[lift]) + ' 1RM</div>' +
      '<div class="pr-edit-row"><input id="prInput-' + lift + '" type="number" inputmode="decimal" step="0.5" min="0" value="' + (w != null ? fmtWeight(w) : '') + '" placeholder="重量"><span>' + esc(state.unit) + '</span></div>' +
      '<div class="pr-edit-btns"><button class="btn small primary" data-act="pr-save" data-lift="' + lift + '">保存</button>' +
        '<button class="btn small ghost" data-act="pr-cancel">取消</button></div></div>';
  }
  return '<div class="pr-card">' +
    '<div class="pr-lift">' + esc(LIFT_LABEL[lift]) + ' 1RM</div>' +
    '<div class="pr-weight">' + (w != null ? fmtWeight(w) : '—') + '<small>' + esc(state.unit) + '</small></div>' +
    '<div class="pr-date">' + (pr && pr.achieved_on ? esc(fmtDate(pr.achieved_on)) : '未设置') + '</div>' +
    '<button class="btn small ghost" data-act="pr-edit" data-lift="' + lift + '">' + icon('edit') + '编辑</button>' +
  '</div>';
}

export const meView = {
  render() {
    if (!state.user) return loginGate('登录后管理体重与 PR');
    const u = state.unit;
    const bw = state.bodyweight[0];
    const bwW = bw ? convert(bw.weight, bw.unit, u) : null;
    let bwHist = '';
    state.bodyweight.slice(0, 15).forEach(function (b) {
      bwHist += '<div class="bw-row"><span class="bw-date">' + esc(fmtDate(b.logged_on)) + '</span>' +
        '<span class="bw-w">' + fmtWeight(convert(b.weight, b.unit, u)) + ' ' + esc(u) + '</span>' +
        '<button class="icon-btn sm" data-act="bw-del" data-id="' + b.id + '" title="删除">' + icon('trash') + '</button></div>';
    });
    return '<div class="page-head"><h1>我的</h1></div>' +
      '<div class="profile-card">' +
        '<div class="pf-avatar">' + icon('me') + '</div>' +
        '<div class="pf-info"><strong>' + esc(state.user.email || '已登录') + '</strong>' +
          (state.admin ? '<span class="admin-badge">管理员</span>' : '<span class="pf-sub">训练数据云端同步</span>') + '</div>' +
        '<button class="btn small ghost" data-act="logout">' + icon('logout') + '退出</button>' +
      '</div>' +
      '<div class="unit-row"><span>重量单位</span><div class="unit-toggle">' +
        '<button class="' + (u === 'kg' ? 'on' : '') + '" data-act="unit" data-unit="kg">kg</button>' +
        '<button class="' + (u === 'lbs' ? 'on' : '') + '" data-act="unit" data-unit="lbs">lbs</button>' +
      '</div></div>' +
      '<div class="section-title">' + icon('scale') + '体重</div>' +
      '<div class="bw-card">' +
        '<div class="bw-current"><span class="bw-num">' + (bwW != null ? fmtWeight(bwW) : '—') + '</span><small>' + esc(u) + '</small>' +
          (bw ? '<span class="bw-cur-date">' + esc(fmtDate(bw.logged_on)) + '</span>' : '') + '</div>' +
        '<div class="bw-add"><input id="bwWeight" type="number" inputmode="decimal" step="0.1" min="0" placeholder="今日体重"><span>' + esc(u) + '</span>' +
          '<input id="bwDate" type="date" value="' + todayStr() + '"><button class="btn small primary" data-act="bw-add">记录</button></div>' +
      '</div>' +
      (bwHist ? '<div class="bw-hist">' + bwHist + '</div>' : '<div class="muted-note">还没有体重记录。</div>') +
      '<div class="section-title">' + icon('trophy') + '三大项 PR（最佳 1RM）</div>' +
      '<div class="pr-grid">' + SBD.map(prCard).join('') + '</div>' +
      '<div class="muted-note">PR 可手动编辑；训练保存时按完成组自动估算（e1RM）并刷新最佳成绩，用于训练重量预填。</div>' +
      (state.admin ? '<div class="section-title">管理</div><button class="admin-entry" data-act="library">' + icon('plan') +
        '<span><strong>动作库维护</strong><small>增删改训练动作，所有用户共享</small></span>' + icon('right') + '</button>' : '') +
      '<div class="about">训练计划库 · Boostcamp 风格重构 · 数据存储于 Supabase</div>';
  },
  mount(root) {
    root.addEventListener('click', async function (e) {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === 'login') { fireLogin(); return; }
      if (act === 'logout') { document.dispatchEvent(new CustomEvent('tp:logout')); return; }
      if (act === 'unit') { setUnit(btn.dataset.unit); return; }
      if (act === 'library') { go('library'); return; }
      if (act === 'bw-add') {
        const w = toNumOrNull(document.getElementById('bwWeight').value);
        const d = document.getElementById('bwDate').value || todayStr();
        if (w == null || w <= 0) { toast('请输入有效体重'); return; }
        const r = await addBodyweight(w, state.unit, d);
        if (r && r.error) { toast('记录失败：' + r.error.message); return; }
        toast('已记录体重'); refresh(); return;
      }
      if (act === 'bw-del') {
        if (!confirmBox('删除这条体重记录？')) return;
        await deleteBodyweight(btn.dataset.id); refresh(); return;
      }
      if (act === 'pr-edit') { editingLift = btn.dataset.lift; refresh(); setTimeout(function () { const i = document.getElementById('prInput-' + editingLift); if (i) { i.focus(); i.select(); } }, 30); return; }
      if (act === 'pr-cancel') { editingLift = null; refresh(); return; }
      if (act === 'pr-save') {
        const lift = btn.dataset.lift;
        const w = toNumOrNull(document.getElementById('prInput-' + lift).value);
        if (w == null || w <= 0) { toast('请输入有效重量'); return; }
        const r = await upsertPR(lift, w, state.unit, todayStr());
        if (r && r.error) { toast('保存失败：' + r.error.message); return; }
        editingLift = null; toast('已更新 ' + LIFT_LABEL[lift] + ' PR'); refresh(); return;
      }
    });
  }
};