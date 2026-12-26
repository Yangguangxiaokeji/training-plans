/* Shared helpers for views. */
import { state, setActiveProgram } from '../api.js';
import { go } from '../router.js';
import { confirmBox, toast, esc, icon, convert } from '../ui.js';
import { getProgram } from '../data.js';

export function loginGate(msg) {
  return '<div class="gate">' +
    '<div class="gate-ic">' + icon('me') + '</div>' +
    '<h2>' + esc(msg || '登录后开始训练') + '</h2>' +
    '<p>邮箱登录或注册，训练数据云端同步，手机与网页一致。</p>' +
    '<button class="btn primary" data-action="login">登录 / 注册</button>' +
  '</div>';
}
export function fireLogin() { document.dispatchEvent(new CustomEvent('tp:login')); }

export function buildRM(program) {
  const def = (program.data.defaults && program.data.defaults.rm) || {};
  const rm = {};
  ['sq', 'bn', 'dl', 'ohp'].forEach(function (l) {
    const pr = state.prs[l];
    if (pr && pr.weight != null) rm[l] = convert(pr.weight, pr.unit, state.unit);
    else if (def[l] != null) rm[l] = def[l];
  });
  return rm;
}

export function doneDays(programId) {
  const s = {};
  state.sessions.forEach(function (x) { if (x.plan_id === programId) s[x.week + '|' + x.day] = true; });
  return s;
}

export async function startProgram(program) {
  if (!state.user) { fireLogin(); return; }
  const cur = state.program;
  if (cur && cur.program_id === program.id) { go('train'); return; }
  if (cur && cur.program_id !== program.id) {
    if (!confirmBox('切换到「' + program.title + '」？\n当前计划进度将重置为第 1 周第 1 天（历史记录保留）。')) return;
  }
  const r = await setActiveProgram(program.id, program.title);
  if (r && r.error) { toast('设置失败：' + r.error.message); return; }
  toast('已开始：' + program.title);
  go('train');
}

export function backBtn(path, label) {
  return '<button class="back-link" data-action="back" data-to="' + path + '">' + icon('left') + esc(label || '返回') + '</button>';
}
export function bindBack(root) {
  root.addEventListener('click', function (e) {
    const b = e.target.closest('[data-action="back"]');
    if (b) { e.preventDefault(); go(b.dataset.to); }
  });
}