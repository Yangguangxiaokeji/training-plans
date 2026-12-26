/* Admin-only exercise library maintenance (CRUD), ported into the SPA. */
import { state, loadLibrary, addExercise, updateExercise, deleteExercise } from '../api.js';
import { go, refresh } from '../router.js';
import { esc, icon, toast, confirmBox } from '../ui.js';
import { CATS } from '../data.js';
import { loginGate, fireLogin, backBtn, bindBack } from './common.js';

let keyword = '';
let editingId = null;

function catOptions(sel) {
  return [''].concat(CATS).map(function (c) {
    return '<option value="' + esc(c) + '"' + (c === sel ? ' selected' : '') + '>' + (c || '未分类') + '</option>';
  }).join('');
}
function filtered() {
  const kw = keyword.toLowerCase();
  return state.library.filter(function (r) { return !kw || (r.name || '').toLowerCase().indexOf(kw) >= 0; });
}
function countText() {
  return '共 ' + state.library.length + ' 个动作' + (keyword ? ' · 匹配 ' + filtered().length : '');
}
function listHtml() {
  const rows = filtered();
  if (!rows.length) return '<div class="muted-note">' + (state.library.length ? '没有匹配「' + esc(keyword) + '」的动作。' : '动作库还是空的，先在上面添加几个动作。') + '</div>';
  const byCat = {};
  rows.forEach(function (r) { const c = r.category || '未分类'; (byCat[c] = byCat[c] || []).push(r); });
  let h = '';
  CATS.concat(['未分类']).forEach(function (c) {
    const items = byCat[c]; if (!items || !items.length) return;
    h += '<div class="lib-cat">' + esc(c) + '<span class="line"></span>' + items.length + '</div>';
    items.forEach(function (r) {
      if (editingId === r.id) {
        h += '<div class="lib-row" data-id="' + r.id + '">' +
          '<input class="lib-edit" type="text" maxlength="40" value="' + esc(r.name) + '">' +
          '<button class="icon-btn sm" data-act="save-edit" title="保存">' + icon('check') + '</button>' +
          '<button class="icon-btn sm" data-act="cancel-edit" title="取消">' + icon('x') + '</button></div>';
      } else {
        h += '<div class="lib-row" data-id="' + r.id + '">' +
          '<span class="lib-name">' + esc(r.name) + '</span>' +
          '<select class="lib-cat-sel" data-act="cat">' + catOptions(r.category || '') + '</select>' +
          '<button class="icon-btn sm" data-act="edit" title="改名">' + icon('edit') + '</button>' +
          '<button class="icon-btn sm danger" data-act="del" title="删除">' + icon('trash') + '</button></div>';
      }
    });
  });
  return h;
}
function rowById(id) { return state.library.find(function (r) { return String(r.id) === String(id); }); }
function dupName(name, exceptId) { return state.library.some(function (r) { return r.name === name && String(r.id) !== String(exceptId); }); }
function maxSort() { return state.library.reduce(function (m, r) { return Math.max(m, r.sort || 0); }, -1); }

export const libraryView = {
  render() {
    if (!state.user) return loginGate('请使用管理员账号登录');
    if (!state.admin) {
      return backBtn('me', '我的') + '<div class="gate"><div class="gate-ic">' + icon('x') + '</div>' +
        '<h2>无权限</h2><p>当前账号不是管理员，不能维护动作库。<br>数据库层面也只允许管理员写入。</p></div>';
    }
    return backBtn('me', '我的') +
      '<div class="page-head"><h1>动作库维护 <span class="admin-badge">仅管理员</span></h1>' +
      '<p>统一动作库，记录训练时可搜索替换。改动实时写入 Supabase，所有用户共享。</p></div>' +
      '<div class="lib-toolbar"><input id="libSearch" type="search" placeholder="搜索动作名…" value="' + esc(keyword) + '">' +
        '<button class="btn small ghost" data-act="refresh">刷新</button><span class="lib-count" id="libCount">' + countText() + '</span></div>' +
      '<div class="lib-add"><input id="newEx" type="text" maxlength="40" placeholder="新增动作名（如：六角杠硬拉）">' +
        '<select id="newExCat">' + catOptions('腿部') + '</select>' +
        '<button class="btn small primary" data-act="add">添加</button></div>' +
      '<div id="libList">' + listHtml() + '</div>';
  },
  mount(root) {
    bindBack(root);
    if (!state.user || !state.admin) {
      root.addEventListener('click', function (e) { if (e.target.closest('[data-act="login"]')) fireLogin(); });
      return;
    }
    function repaint() {
      const el = document.getElementById('libList'); if (el) el.innerHTML = listHtml();
      const c = document.getElementById('libCount'); if (c) c.textContent = countText();
      if (editingId != null) { const inp = document.querySelector('#libList .lib-edit'); if (inp) { inp.focus(); inp.select(); } }
    }
    const search = document.getElementById('libSearch');
    if (search) search.addEventListener('input', function (e) { keyword = (e.target.value || '').trim(); repaint(); });

    root.addEventListener('click', async function (e) {
      const btn = e.target.closest('[data-act]');
      if (!btn) return;
      const act = btn.dataset.act;
      if (act === 'refresh') { await loadLibrary(); repaint(); return; }
      if (act === 'add') {
        const inp = document.getElementById('newEx'); const v = (inp.value || '').trim();
        if (!v) { inp.focus(); return; }
        if (dupName(v, null)) { toast('「' + v + '」已经在动作库里了'); return; }
        const cat = document.getElementById('newExCat').value || '';
        btn.disabled = true;
        const r = await addExercise(v, cat, maxSort() + 1);
        btn.disabled = false;
        if (r && r.error) { toast(/duplicate|unique/i.test(r.error.message || '') ? '这个动作已经有了' : ('添加失败：' + r.error.message)); return; }
        inp.value = ''; keyword = ''; const s = document.getElementById('libSearch'); if (s) s.value = '';
        repaint(); toast('已添加：' + v); return;
      }
      const rowEl = btn.closest('.lib-row'); const id = rowEl ? rowEl.dataset.id : null; const row = rowById(id);
      if (act === 'edit') { editingId = id; repaint(); }
      else if (act === 'cancel-edit') { editingId = null; repaint(); }
      else if (act === 'save-edit') {
        const inp = rowEl.querySelector('.lib-edit'); const v = (inp.value || '').trim();
        if (!v) { inp.focus(); return; }
        if (row && v === row.name) { editingId = null; repaint(); return; }
        if (dupName(v, id)) { toast('「' + v + '」已经存在'); return; }
        btn.disabled = true;
        const r = await updateExercise(id, { name: v });
        btn.disabled = false;
        if (r && r.error) { toast(/duplicate|unique/i.test(r.error.message || '') ? '这个动作已经有了' : ('改名失败：' + r.error.message)); return; }
        editingId = null; repaint(); toast('已改名：' + v);
      } else if (act === 'del') {
        if (!row) return;
        if (!confirmBox('从动作库删除「' + row.name + '」？已保存的训练记录不受影响。')) return;
        btn.disabled = true;
        const r = await deleteExercise(id);
        btn.disabled = false;
        if (r && r.error) { toast('删除失败：' + r.error.message); return; }
        repaint(); toast('已删除：' + row.name);
      }
    });

    root.addEventListener('change', async function (e) {
      const sel = e.target.closest('select[data-act="cat"]');
      if (!sel) return;
      const rowEl = sel.closest('.lib-row'); const id = rowEl.dataset.id; const row = rowById(id);
      const v = sel.value;
      const r = await updateExercise(id, { category: v });
      if (r && r.error) { toast('修改分类失败：' + r.error.message); if (row) sel.value = row.category; return; }
      repaint(); toast('已更新分类');
    });

    root.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.classList.contains('lib-edit')) { const b = e.target.closest('.lib-row').querySelector('[data-act="save-edit"]'); if (b) b.click(); }
      if (e.key === 'Escape' && editingId != null) { editingId = null; repaint(); }
    });
  }
};