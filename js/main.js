/* App bootstrap: chrome (header / tabbar / auth), routes, state subscription. */
import * as api from './api.js';
import * as router from './router.js';
import * as ui from './ui.js';
import { planView, programView } from './views/plan.js';
import { trainView } from './views/train.js';
import { workoutView } from './views/workout.js';
import { historyView, sessionView } from './views/history.js';
import { meView } from './views/me.js';
import { libraryView } from './views/library.js';

const TABS = [
  { route: 'plan', label: '计划', icon: 'plan' },
  { route: 'train', label: '训练', icon: 'train' },
  { route: 'history', label: '记录', icon: 'history' },
  { route: 'me', label: '我的', icon: 'me' }
];
const ACTIVE_MAP = { program: 'plan', workout: 'train', session: 'history', library: 'me' };
let authMode = 'login';

function buildNav() {
  document.getElementById('topNav').innerHTML = TABS.map(function (t) {
    return '<a href="#/' + t.route + '" data-route="' + t.route + '">' + t.label + '</a>';
  }).join('');
  document.getElementById('tabbar').innerHTML = TABS.map(function (t) {
    return '<a href="#/' + t.route + '" data-route="' + t.route + '">' + ui.icon(t.icon) + '<span>' + t.label + '</span></a>';
  }).join('');
}

function updateChrome(current) {
  const active = ACTIVE_MAP[current] || current;
  document.querySelectorAll('[data-route]').forEach(function (el) {
    el.classList.toggle('active', el.dataset.route === active);
  });
  document.body.classList.toggle('workout-mode', current === 'workout');
  const ha = document.getElementById('headerActions');
  if (api.state.user) {
    ha.innerHTML = '<span class="ha-user" title="' + ui.esc(api.state.user.email) + '">' + ui.esc(api.state.user.email) + '</span>' +
      (api.state.admin ? '<a class="ha-admin" href="#/library">动作库</a>' : '') +
      '<button class="btn small ghost" id="haLogout">退出</button>';
    document.getElementById('haLogout').addEventListener('click', doLogout);
  } else {
    ha.innerHTML = '<button class="btn small primary" id="haLogin">登录 / 注册</button>';
    document.getElementById('haLogin').addEventListener('click', function () { openAuth(''); });
  }
  const dl = document.getElementById('exDL');
  if (dl) dl.innerHTML = api.state.library.map(function (it) { return '<option value="' + ui.esc(it.name) + '"></option>'; }).join('');
}

/* ---------------- auth dialog ---------------- */
function setAuthMsg(msg, ok) {
  const el = document.getElementById('authMsg');
  el.textContent = msg || '';
  el.className = 'auth-msg' + (ok ? ' ok' : '');
}
function setAuthMode(mode) {
  authMode = mode === 'signup' ? 'signup' : 'login';
  document.querySelectorAll('#authDialog [data-auth-mode]').forEach(function (b) {
    b.classList.toggle('on', b.dataset.authMode === authMode);
  });
  document.getElementById('authTitle').textContent = authMode === 'signup' ? '注册账号' : '登录';
  document.getElementById('authSubmit').textContent = authMode === 'signup' ? '注册并登录' : '登录';
  document.getElementById('authPassword').setAttribute('autocomplete', authMode === 'signup' ? 'new-password' : 'current-password');
  document.getElementById('authTip').textContent = authMode === 'signup'
    ? '开放注册：邮箱 + 至少 6 位密码，注册后自动登录。'
    : '还没账号？点上面的「注册」。';
}
function openAuth(notice) {
  setAuthMode('login');
  setAuthMsg(notice || '', '');
  document.getElementById('authEmail').value = '';
  document.getElementById('authPassword').value = '';
  ui.showModal(document.getElementById('authDialog'));
  setTimeout(function () { try { document.getElementById('authEmail').focus(); } catch (e) {} }, 60);
}
function closeAuth() { ui.hideModal(document.getElementById('authDialog')); }

function authErrorText(err) {
  const m = (err && (err.message || err.error_description || err.msg)) || '';
  if (/Invalid login credentials/i.test(m)) return '邮箱或密码不对，再试一次。';
  if (/User already registered/i.test(m)) return '这个邮箱已经注册过了，切到「登录」直接登录。';
  if (/Password should be at least|Password is too short/i.test(m)) return '密码至少 6 位。';
  if (/Unable to validate email|invalid format|is invalid/i.test(m)) return '邮箱格式看起来不对。';
  if (/rate limit|too many/i.test(m)) return '操作太频繁了，等一会儿再试。';
  if (/Email not confirmed/i.test(m)) return '这个账号需要邮箱确认，请换一个邮箱或联系管理员。';
  if (/signups not allowed/i.test(m)) return '当前已关闭注册。';
  return m || '出错了，请稍后再试。';
}
function submitAuth(e) {
  e.preventDefault();
  const email = document.getElementById('authEmail').value.trim();
  const pwd = document.getElementById('authPassword').value;
  if (!email || !/^\S+@\S+\.\S+$/.test(email)) { setAuthMsg('请输入正确的邮箱地址。'); return; }
  if (pwd.length < 6) { setAuthMsg('密码至少 6 位。'); return; }
  const btn = document.getElementById('authSubmit');
  const old = btn.textContent;
  btn.disabled = true; btn.textContent = authMode === 'signup' ? '注册中…' : '登录中…';
  const req = authMode === 'signup' ? api.signUp(email, pwd) : api.signIn(email, pwd);
  req.then(function (res) {
    btn.disabled = false; btn.textContent = old;
    if (res && res.error) { setAuthMsg(authErrorText(res.error)); return; }
    if (authMode === 'signup' && res && res.data && !res.data.session) { setAuthMsg('注册成功，请查收邮箱确认后再登录。', true); return; }
    closeAuth();
    ui.toast(authMode === 'signup' ? '注册成功，已登录 ✓' : '登录成功 ✓');
  }).catch(function (err) {
    btn.disabled = false; btn.textContent = old;
    setAuthMsg(authErrorText(err));
  });
}
function doLogout() {
  api.signOut().then(function () { ui.toast('已退出登录'); router.go('plan'); });
}
function bindAuth() {
  const dlg = document.getElementById('authDialog');
  document.getElementById('authClose').addEventListener('click', closeAuth);
  dlg.querySelectorAll('[data-auth-mode]').forEach(function (b) {
    b.addEventListener('click', function () { setAuthMode(b.dataset.authMode); setAuthMsg(''); });
  });
  document.getElementById('authForm').addEventListener('submit', submitAuth);
  dlg.addEventListener('click', function (e) { if (e.target === dlg) closeAuth(); });
}

/* ---------------- init ---------------- */
function init() {
  buildNav();
  bindAuth();
  ui.bindRest();
  router.register('plan', planView);
  router.register('program', programView);
  router.register('train', trainView);
  router.register('workout', workoutView);
  router.register('history', historyView);
  router.register('session', sessionView);
  router.register('me', meView);
  router.register('library', libraryView);
  router.init(document.getElementById('view'), updateChrome);
  api.subscribe(function () { router.refresh(); });
  document.addEventListener('tp:login', function () { openAuth(''); });
  document.addEventListener('tp:logout', doLogout);
  api.initAuth().then(function () { router.refresh(); });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();