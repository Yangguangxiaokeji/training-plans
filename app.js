/* Training Plans · shared app: Supabase auth + workout logging (timer / RPE / swap exercises) */
(function () {
  'use strict';
  var cfg = window.APP_CONFIG || {};
  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_KEY || !window.supabase) return;

  var sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY);

  var currentUser = null;
  var adminFlag = false;
  var authCbs = [];
  var pendingAfterLogin = null;
  var pendingDay = null;
  var authMode = 'login';
  var statusKey = null;
  var statusMap = {};
  var logState = null;
  var logTimer = null;
  var logStartedAt = 0;
  var library = [];
  var obsTimer = null;
  var toastTimer = null;

  var PLANS_BY_FILE = {
    'candito-linear.html': { id: 'candito-linear', title: 'Candito Linear · 力量/控制' },
    'tsa-v2.html': { id: 'tsa-v2', title: 'TSA 9 周中级计划 · v2.0' },
    'tsa-v1.html': { id: 'tsa-v1', title: 'TSA 9 周中级计划 · Excel 版' }
  };

  /* ---------------- helpers ---------------- */
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function todayStr() { var d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function fmtDuration(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h > 0 ? (h + ':' + pad2(m) + ':' + pad2(s)) : (pad2(m) + ':' + pad2(s));
  }
  function toNumOrNull(v) {
    if (v == null || v === '') return null;
    var n = typeof v === 'number' ? v : parseFloat(v);
    return isFinite(n) ? Math.round(n * 100) / 100 : null;
  }
  function isAdmin() { return !!adminFlag; }

  function refreshAdmin() {
    if (!currentUser) { adminFlag = false; renderWidget(); return Promise.resolve(false); }
    return sb.rpc('is_admin').then(function (r) {
      adminFlag = !!(r && r.data === true);
      renderWidget();
      return adminFlag;
    }).catch(function () { adminFlag = false; return false; });
  }

  function toast(msg) {
    var el = document.getElementById('tpToast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2800);
  }

  function currentPlan() {
    var file = (location.pathname.split('/').pop() || 'index.html');
    if (PLANS_BY_FILE[file]) return PLANS_BY_FILE[file];
    if (file === '' || file === 'index.html' || file === 'history.html' || file === 'swap-admin.html') return null;
    return { id: file.replace(/\.html$/i, ''), title: (document.title || file).split('·').slice(0, 2).join('·').trim() };
  }

  function currentWeek() {
    try {
      var p = new URLSearchParams(location.hash.replace(/^#/, ''));
      var w = parseInt(p.get('w'), 10);
      if (w > 0) return w;
    } catch (e) {}
    var k = $('.kicker');
    if (k) { var m = (k.textContent || '').match(/WEEK\s*0*(\d+)/i); if (m) return parseInt(m[1], 10); }
    return 1;
  }

  function currentUnit() {
    var on = $('.unit-toggle button.on');
    if (on) { var t = (on.textContent || '').trim(); if (t === 'kg' || t === 'lbs') return t; }
    return 'kg';
  }

  function dayOf(card) {
    var n = card.querySelector('.day-num');
    if (n) { var m = (n.textContent || '').match(/(\d+)/); if (m) return parseInt(m[1], 10); }
    return $$('#main .day-card').indexOf(card) + 1;
  }

  function findCardByDay(day) {
    var cards = $$('#main .day-card');
    for (var i = 0; i < cards.length; i++) { if (dayOf(cards[i]) === day) return cards[i]; }
    return null;
  }

  /* ---------------- parse a day card from the page DOM ---------------- */
  function parseDayCard(card) {
    var exs = [];
    $$('.ex', card).forEach(function (ex) {
      var nameEl = ex.querySelector('.ex-name');
      var tagEl = ex.querySelector('.ex-tags .tag');
      var name = nameEl ? nameEl.textContent.trim() : '动作';
      var sets = [];
      $$('.ex-schemes .sch', ex).forEach(function (sch) {
        var main = sch.querySelector('.sch-main');
        var bs = main ? main.querySelectorAll('b') : [];
        var setsN = 1, repsTxt = '';
        if (bs.length >= 2) {
          setsN = parseInt(bs[0].textContent, 10) || 1;
          repsTxt = (bs[1].textContent || '').trim();
        } else if (bs.length === 1) {
          setsN = 1;
          repsTxt = (bs[0].textContent || '').trim();
        }
        var wt = null;
        var wtEl = sch.querySelector('.sch-wt');
        if (wtEl && !wtEl.classList.contains('alt')) {
          var wb = wtEl.querySelector('b');
          if (wb) { var wv = parseFloat(wb.textContent); if (isFinite(wv)) wt = wv; }
        }
        var repsPrefill = null;
        if (!/RM/i.test(repsTxt)) {
          var m = repsTxt.match(/\d+/);
          if (m) repsPrefill = parseInt(m[0], 10);
        }
        for (var i = 0; i < setsN; i++) sets.push({ weight: wt, reps: repsPrefill, rpe: null, done: false });
      });
      if (sets.length) {
        exs.push({ name: name, orig: name, tag: tagEl ? tagEl.textContent.trim() : '', sets: sets });
      }
    });
    return exs;
  }

  function normEntries(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.map(function (ex) {
      var name = String(ex.name || '动作');
      var sets = Array.isArray(ex.sets) ? ex.sets.map(function (s) {
        return {
          weight: (typeof s.weight === 'number' && isFinite(s.weight)) ? s.weight : toNumOrNull(s.weight),
          reps: (typeof s.reps === 'number' && isFinite(s.reps)) ? s.reps : toNumOrNull(s.reps),
          rpe: toNumOrNull(s.rpe),
          done: !!s.done
        };
      }) : [];
      return {
        name: name,
        orig: ex.orig ? String(ex.orig) : name,
        tag: ex.tag ? String(ex.tag) : '',
        sets: sets
      };
    });
  }

  /* ---------------- exercise library (maintained by admin in library-admin.html) ---------------- */
  function loadLibrary() {
    return sb.from('exercises').select('name,category,sort').order('sort', { ascending: true }).order('name', { ascending: true }).then(function (res) {
      if (res && !res.error && Array.isArray(res.data)) {
        library = res.data.map(function (r) { return { name: String(r.name || ''), category: String(r.category || '') }; }).filter(function (r) { return r.name; });
        var dl = document.getElementById('tpExLibraryDL');
        if (dl) dl.innerHTML = library.map(function (it) { return '<option value="' + esc(it.name) + '"></option>'; }).join('');
      }
      return library;
    }).catch(function () { return library; });
  }

  /* ---------------- UI: widget + dialogs ---------------- */
  function injectUi() {
    if (document.getElementById('tpWidget')) return;
    var wrap = document.createElement('div');
    wrap.className = 'tp-widget';
    wrap.id = 'tpWidget';
    document.body.appendChild(wrap);

    var html = '' +
      '<dialog id="tpAuthDialog" class="tp-dlg tp-auth-dlg">' +
        '<div class="tp-dlg-inner">' +
          '<div class="tp-dlg-head">' +
            '<div>' +
              '<div class="tp-kicker">ACCOUNT</div>' +
              '<h3 id="tpAuthTitle">登录</h3>' +
              '<p id="tpAuthSub" style="display:none"></p>' +
            '</div>' +
            '<button type="button" class="tp-x" id="tpAuthClose" aria-label="关闭">×</button>' +
          '</div>' +
          '<div class="tp-dlg-body">' +
            '<div class="tp-auth-tabs">' +
              '<button type="button" data-auth-mode="login" class="on">登录</button>' +
              '<button type="button" data-auth-mode="signup">注册</button>' +
            '</div>' +
            '<form id="tpAuthForm" novalidate>' +
              '<label class="tp-field"><span>邮箱</span><input id="tpAuthEmail" type="email" autocomplete="email" placeholder="you@example.com" required></label>' +
              '<label class="tp-field"><span>密码</span><input id="tpAuthPassword" type="password" autocomplete="current-password" placeholder="至少 6 位" required minlength="6"></label>' +
              '<div class="tp-auth-msg" id="tpAuthMsg"></div>' +
              '<button type="submit" class="tp-btn primary tp-auth-submit" id="tpAuthSubmit">登录</button>' +
            '</form>' +
            '<p class="tp-auth-tip" id="tpAuthTip">还没账号？点上面的「注册」——开放注册，注册后自动登录。</p>' +
          '</div>' +
        '</div>' +
      '</dialog>' +

      '<dialog id="tpLogDialog" class="tp-dlg tp-log-dlg">' +
        '<div class="tp-dlg-inner">' +
          '<div class="tp-dlg-head">' +
            '<div class="tp-dlg-head-main">' +
              '<div class="tp-kicker">WORKOUT LOG · <span id="tpLogState" class="tp-log-run">进行中</span></div>' +
              '<h3 id="tpLogTitle">记录训练</h3>' +
              '<p id="tpLogSub"></p>' +
            '</div>' +
            '<div class="tp-timer" id="tpTimerBox">' +
              '<div class="tp-timer-num live" id="tpLogTimer">00:00</div>' +
              '<div class="tp-timer-label"><span class="tp-timer-dot"></span><span id="tpTimerLabel">计时中</span></div>' +
            '</div>' +
            '<button type="button" class="tp-x" id="tpLogClose" aria-label="关闭">×</button>' +
          '</div>' +
          '<div class="tp-dlg-body" id="tpLogBody"></div>' +
          '<div class="tp-dlg-foot">' +
            '<span class="tp-foot-hint" id="tpFootHint"></span>' +
            '<span class="tp-spacer"></span>' +
            '<button type="button" class="tp-btn danger" id="tpLogDelete" style="display:none">删除本次记录</button>' +
            '<button type="button" class="tp-btn" id="tpLogCancel">取消</button>' +
            '<button type="button" class="tp-btn primary" id="tpLogSave">▶ 完成并保存</button>' +
          '</div>' +
        '</div>' +
      '</dialog>' +

      '<datalist id="tpExLibraryDL"></datalist>' +
      '<div class="tp-toast" id="tpToast"></div>';

    document.body.insertAdjacentHTML('beforeend', html);
  }

  function renderWidget() {
    var el = document.getElementById('tpWidget');
    if (!el) return;
    if (currentUser) {
      var email = currentUser.email || '已登录';
      el.innerHTML =
        '<span class="tp-user" title="' + esc(email) + '">' + esc(email) + '</span>' +
        (isAdmin() ? '<a class="tp-btn" href="library-admin.html">动作库</a>' : '') +
        '<a class="tp-btn" href="history.html">我的记录</a>' +
        '<button type="button" class="tp-btn" id="tpLogoutBtn">退出</button>';
    } else {
      el.innerHTML = '<button type="button" class="tp-btn primary" id="tpLoginBtn">登录 / 注册</button>';
    }
  }

  function showModal(d) {
    if (!d) return;
    if (typeof d.showModal === 'function') { if (!d.open) { try { d.showModal(); } catch (e) {} } }
    else d.setAttribute('open', '');
  }
  function hideModal(d) {
    if (!d) return;
    if (typeof d.close === 'function') { if (d.open) { try { d.close(); } catch (e) {} } }
    else d.removeAttribute('open');
  }

  function setAuthMsg(msg, kind) {
    var el = document.getElementById('tpAuthMsg');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'tp-auth-msg' + (kind === 'ok' ? ' ok' : '');
  }

  function setAuthMode(mode) {
    authMode = mode === 'signup' ? 'signup' : 'login';
    $$('#tpAuthDialog [data-auth-mode]').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-auth-mode') === authMode);
    });
    var title = document.getElementById('tpAuthTitle');
    var submit = document.getElementById('tpAuthSubmit');
    var pwd = document.getElementById('tpAuthPassword');
    var tip = document.getElementById('tpAuthTip');
    if (title) title.textContent = authMode === 'signup' ? '注册账号' : '登录';
    if (submit) submit.textContent = authMode === 'signup' ? '注册并登录' : '登录';
    if (pwd) pwd.setAttribute('autocomplete', authMode === 'signup' ? 'new-password' : 'current-password');
    if (tip) tip.textContent = authMode === 'signup'
      ? '开放注册：邮箱 + 至少 6 位密码，注册后会自动登录。'
      : '还没账号？点上面的「注册」。';
  }

  function openAuth(notice) {
    var dlg = document.getElementById('tpAuthDialog');
    setAuthMode('login');
    setAuthMsg(notice || '', '');
    var e = document.getElementById('tpAuthEmail'), p = document.getElementById('tpAuthPassword');
    if (e) e.value = '';
    if (p) p.value = '';
    showModal(dlg);
    setTimeout(function () { try { if (e) e.focus(); } catch (err) {} }, 60);
    var sub = document.getElementById('tpAuthSub');
    if (sub) { sub.style.display = notice ? '' : 'none'; sub.textContent = notice || ''; }
  }
  function closeAuth() { hideModal(document.getElementById('tpAuthDialog')); }

  function authErrorText(err) {
    var m = (err && (err.message || err.error_description || err.msg)) || '';
    if (/Invalid login credentials/i.test(m)) return '邮箱或密码不对，再试一次。';
    if (/User already registered/i.test(m)) return '这个邮箱已经注册过了，切到「登录」直接登录。';
    if (/Password should be at least|Password is too short/i.test(m)) return '密码至少 6 位。';
    if (/Unable to validate email|invalid format|is invalid/i.test(m)) return '邮箱格式看起来不对。';
    if (/rate limit|too many/i.test(m)) return '操作太频繁了，等一会儿再试。';
    if (/Email not confirmed/i.test(m)) return '这个账号需要邮箱确认，请换一个邮箱或联系管理员。';
    if (/signups not allowed|Signups not allowed/i.test(m)) return '当前已关闭注册。';
    return m || '出错了，请稍后再试。';
  }

  function submitAuth(e) {
    if (e) e.preventDefault();
    var emailEl = document.getElementById('tpAuthEmail');
    var pwdEl = document.getElementById('tpAuthPassword');
    var email = (emailEl ? emailEl.value : '').trim();
    var pwd = pwdEl ? pwdEl.value : '';
    if (!email || !/^\S+@\S+\.\S+$/.test(email)) { setAuthMsg('请输入正确的邮箱地址。'); return; }
    if (pwd.length < 6) { setAuthMsg('密码至少 6 位。'); return; }
    var btn = document.getElementById('tpAuthSubmit');
    var old = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = authMode === 'signup' ? '注册中…' : '登录中…'; }
    var req = authMode === 'signup'
      ? sb.auth.signUp({ email: email, password: pwd })
      : sb.auth.signInWithPassword({ email: email, password: pwd });
    req.then(function (res) {
      if (btn) { btn.disabled = false; btn.textContent = old; }
      if (res && res.error) { setAuthMsg(authErrorText(res.error)); return; }
      if (authMode === 'signup' && res && res.data && !res.data.session) {
        setAuthMsg('注册成功，请查收邮箱确认后再登录。', 'ok');
        return;
      }
      closeAuth();
      toast(authMode === 'signup' ? '注册成功，已登录 ✓' : '登录成功 ✓');
      if (res && res.data && res.data.session) handleSession(res.data.session);
    }).catch(function (err) {
      if (btn) { btn.disabled = false; btn.textContent = old; }
      setAuthMsg(authErrorText(err));
    });
  }

  /* ---------------- plan page: 记录 buttons ---------------- */
  function needsInjection() {
    var cards = $$('#main .day-card');
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      if (c.classList.contains('rest-card') || !c.querySelector('.ex')) continue;
      if (!c.querySelector('.tp-log-btn')) return true;
    }
    return false;
  }

  function injectDayButtons() {
    var plan = currentPlan();
    if (!plan) return;
    $$('#main .day-card').forEach(function (card) {
      if (card.classList.contains('rest-card') || !card.querySelector('.ex')) return;
      if (card.querySelector('.tp-log-btn')) return;
      var head = card.querySelector('.day-head');
      if (!head) return;
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tp-log-btn';
      btn.textContent = '记录';
      btn.title = '开始计时并记录这次训练（重量 / 次数 / RPE / 完成）';
      var meta = head.querySelector('.day-meta');
      if (meta) head.insertBefore(btn, meta); else head.appendChild(btn);
    });
    refreshStatus(false);
    applyStatus();
  }

  function applyStatus() {
    $$('#main .day-card').forEach(function (card) {
      var btn = card.querySelector('.tp-log-btn');
      if (!btn) return;
      var rec = currentUser && statusMap[dayOf(card)];
      var want = rec ? '✓ 已记录' : '记录';
      if (btn.textContent !== want) btn.textContent = want;
      btn.classList.toggle('recorded', !!rec);
    });
  }

  function refreshStatus(force) {
    var plan = currentPlan();
    if (!plan) return;
    var week = currentWeek();
    if (!currentUser) { statusKey = null; statusMap = {}; applyStatus(); return; }
    var key = plan.id + '|' + week;
    if (!force && statusKey === key) { applyStatus(); return; }
    statusKey = key;
    sb.from('sessions').select('id,day').eq('plan_id', plan.id).eq('week', week).then(function (res) {
      if (statusKey !== key) return;
      if (res.error) return;
      var map = {};
      (res.data || []).forEach(function (r) { map[r.day] = r; });
      statusMap = map;
      applyStatus();
    });
  }

  function setupPlanPage() {
    var main = document.getElementById('main');
    if (!main) return;
    var mo = new MutationObserver(function () {
      if (obsTimer) return;
      obsTimer = setTimeout(function () {
        obsTimer = null;
        if (needsInjection()) injectDayButtons();
        else refreshStatus(false);
      }, 40);
    });
    mo.observe(main, { childList: true, subtree: true });
    window.addEventListener('hashchange', function () { setTimeout(function () { if (needsInjection()) injectDayButtons(); }, 80); });
    injectDayButtons();
  }

  /* ---------------- log dialog ---------------- */
  function logTimerTick() {
    if (!logState || logState.mode !== 'active') return;
    var el = document.getElementById('tpLogTimer');
    if (el) el.textContent = fmtDuration(Math.floor((Date.now() - logStartedAt) / 1000));
  }
  function startLogTimer() {
    if (logTimer) clearInterval(logTimer);
    logStartedAt = Date.now();
    logTimer = setInterval(logTimerTick, 250);
    logTimerTick();
  }
  function stopLogTimer() {
    if (logTimer) { clearInterval(logTimer); logTimer = null; }
  }

  function openLogDialog(card) {
    var plan = currentPlan();
    if (!plan) return;
    if (!currentUser) {
      pendingDay = dayOf(card);
      pendingAfterLogin = function () {
        var c = pendingDay != null ? findCardByDay(pendingDay) : null;
        pendingDay = null;
        if (c) openLogDialog(c);
      };
      openAuth('登录后即可记录这次训练。');
      return;
    }
    var dlg = document.getElementById('tpLogDialog');
    if (!dlg) return;
    var week = currentWeek();
    var day = dayOf(card);
    var tEl = card.querySelector('.day-title');
    var dayTitle = tEl ? tEl.textContent.trim() : ('训练 ' + day);
    var unit = currentUnit();

    if (logTimer) { clearInterval(logTimer); logTimer = null; }
    logState = null;

    document.getElementById('tpLogTitle').textContent = '第 ' + week + ' 周 · DAY ' + day + ' · ' + dayTitle;
    document.getElementById('tpLogSub').textContent = plan.title + ' · 正在读取…';
    document.getElementById('tpLogBody').innerHTML = '<div style="padding:26px 0;text-align:center;color:#7b776c;font-size:13px">加载中…</div>';
    document.getElementById('tpLogDelete').style.display = 'none';
    document.getElementById('tpLogSave').disabled = true;
    document.getElementById('tpFootHint').textContent = '';
    showModal(dlg);

    var pSession = sb.from('sessions').select('*').eq('plan_id', plan.id).eq('week', week).eq('day', day).maybeSingle();
    var pLib = loadLibrary();
    Promise.all([pSession, pLib]).then(function (arr) {
      var res = arr[0];
      var data = res && !res.error ? res.data : null;
      if (data) {
        logState = {
          plan: plan, week: week, day: day, dayTitle: dayTitle, unit: data.unit || unit,
          entries: normEntries(data.entries), existingId: data.id || null,
          dateStr: data.trained_on || todayStr(), note: data.note || '',
          mode: 'review', durationSec: data.duration_sec || 0,
          startedAt: data.started_at || null, finishedAt: data.finished_at || null
        };
      } else {
        logState = {
          plan: plan, week: week, day: day, dayTitle: dayTitle, unit: unit,
          entries: parseDayCard(card), existingId: null,
          dateStr: todayStr(), note: '',
          mode: 'active', durationSec: 0, startedAt: null, finishedAt: null
        };
      }
      renderLogDialog();
      if (logState.mode === 'active') startLogTimer(); else stopLogTimer();
      document.getElementById('tpLogSave').disabled = !logState.entries.length;
    }).catch(function () {
      logState = {
        plan: plan, week: week, day: day, dayTitle: dayTitle, unit: unit,
        entries: parseDayCard(card), existingId: null,
        dateStr: todayStr(), note: '',
        mode: 'active', durationSec: 0, startedAt: null, finishedAt: null
      };
      renderLogDialog();
      startLogTimer();
    });
  }

  function renderLogDialog() {
    var st = logState;
    if (!st) return;
    document.getElementById('tpLogTitle').textContent = '第 ' + st.week + ' 周 · DAY ' + st.day + ' · ' + st.dayTitle;
    document.getElementById('tpLogSub').textContent = st.plan.title + ' · 重量单位 ' + st.unit + ' · 每组重量 / 次数 / RPE，做完打勾';

    var meta = '<div class="tp-log-meta">' +
      '<label>日期<input type="date" id="tpLogDate" value="' + esc(st.dateStr) + '"></label>' +
      '<label class="tp-note">备注（选填）<input type="text" id="tpLogNote" maxlength="200" placeholder="状态、体重、睡眠…" value="' + esc(st.note) + '"></label>' +
    '</div>';
    document.getElementById('tpLogBody').innerHTML = meta + '<div id="tpLogExs"></div>';
    renderLogExs();
    renderLogChrome();
    document.getElementById('tpLogDelete').style.display = st.existingId ? '' : 'none';
  }

  function renderLogExs() {
    var st = logState;
    if (!st) return;
    var host = document.getElementById('tpLogExs');
    if (!host) return;
    var html = '';
    if (!st.entries.length) {
      html = '<div style="padding:20px 0;text-align:center;color:#7b776c;font-size:13px">这个训练日没有可记录的动作。</div>';
    }
    st.entries.forEach(function (ex, i) {
      var replaced = ex.orig && ex.name !== ex.orig;
      var chips = library.map(function (it) {
        return '<button type="button" class="tp-chip-btn" data-act="pick" data-name="' + esc(it.name) + '">' + esc(it.name) + '</button>';
      }).join('');
      html += '<div class="tp-ex' + (ex.openSwap ? ' swapping' : '') + '" data-ex="' + i + '">' +
        '<div class="tp-ex-head">' +
          '<div class="tp-ex-title">' +
            '<span class="tp-ex-name">' + esc(ex.name) + '</span>' +
            (ex.tag ? '<span class="tp-tag">' + esc(ex.tag) + '</span>' : '') +
            (replaced ? '<span class="tp-ex-replaced">原：' + esc(ex.orig) + ' · <button type="button" class="tp-link" data-act="restore">换回</button></span>' : '') +
          '</div>' +
          '<button type="button" class="tp-swap-btn' + (ex.openSwap ? ' on' : '') + '" data-act="swap">⇄ 替换动作</button>' +
        '</div>';
      if (ex.openSwap) {
        html += '<div class="tp-swap-panel">' +
          '<div class="tp-swap-title">从动作库选择，替换「' + esc(ex.name) + '」：</div>' +
          '<input type="text" class="tp-swap-search" placeholder="搜索动作库（如：深蹲 / 卧推 / 划船）…" autocomplete="off">' +
          (library.length ? '<div class="tp-swap-chips tp-lib-chips">' + chips + '</div>' : '<div class="tp-swap-empty">动作库为空，请管理员先在「动作库」页添加，或直接输入自定义动作名。</div>') +
          '<div class="tp-swap-custom">' +
            '<input type="text" class="tp-swap-input" list="tpExLibraryDL" placeholder="或输入自定义动作名…" maxlength="40">' +
            '<button type="button" class="tp-btn primary small" data-act="custom">使用这个动作</button>' +
            '<button type="button" class="tp-btn small" data-act="closeswap">取消</button>' +
          '</div>' +
        '</div>';
      }
      html += '<div class="tp-sets">' +
        '<div class="tp-set-row tp-set-head"><span></span><span>重量（' + esc(st.unit) + '）</span><span>次数</span><span>RPE</span><span>完成</span></div>';
      ex.sets.forEach(function (s, si) {
        html += '<div class="tp-set-row' + (s.done ? ' done' : '') + '">' +
          '<span class="tp-set-idx">' + (si + 1) + '</span>' +
          '<input class="tp-in tp-w" data-ex="' + i + '" data-set="' + si + '" type="number" inputmode="decimal" step="0.5" min="0" placeholder="重量" value="' + (s.weight != null ? esc(s.weight) : '') + '">' +
          '<input class="tp-in tp-r" data-ex="' + i + '" data-set="' + si + '" type="number" inputmode="numeric" step="1" min="0" placeholder="次数" value="' + (s.reps != null ? esc(s.reps) : '') + '">' +
          '<input class="tp-in tp-rpe" data-ex="' + i + '" data-set="' + si + '" type="number" inputmode="decimal" step="0.5" min="1" max="10" placeholder="—" value="' + (s.rpe != null ? esc(s.rpe) : '') + '">' +
          '<label class="tp-check"><input type="checkbox" class="tp-d" data-ex="' + i + '" data-set="' + si + '"' + (s.done ? ' checked' : '') + '></label>' +
        '</div>';
      });
      html += '</div></div>';
    });
    host.innerHTML = html;
  }

  function renderLogChrome() {
    var st = logState;
    if (!st) return;
    var active = st.mode === 'active';
    document.getElementById('tpLogState').textContent = active ? '进行中' : '已完成';
    document.getElementById('tpLogState').className = active ? 'tp-log-run' : '';
    document.getElementById('tpTimerBox').classList.toggle('stopped', !active);
    var num = document.getElementById('tpLogTimer');
    num.classList.toggle('live', active);
    if (active) {
      document.getElementById('tpTimerLabel').textContent = '计时中';
      document.getElementById('tpFootHint').textContent = '点「完成并保存」才会结束计时并保存入库';
      document.getElementById('tpLogCancel').textContent = '放弃';
      document.getElementById('tpLogSave').textContent = '▶ 完成并保存';
    } else {
      num.textContent = st.durationSec ? fmtDuration(st.durationSec) : '—';
      document.getElementById('tpTimerLabel').textContent = st.durationSec ? '用时（已停表）' : '已停表';
      document.getElementById('tpFootHint').textContent = '记录已完成；修改后点「保存修改」更新（不会重新计时）';
      document.getElementById('tpLogCancel').textContent = '关闭';
      document.getElementById('tpLogSave').textContent = '保存修改';
    }
  }

  function syncLogFromDom() {
    if (!logState) return;
    var d = document.getElementById('tpLogDate');
    var n = document.getElementById('tpLogNote');
    if (d) logState.dateStr = d.value || logState.dateStr;
    if (n) logState.note = n.value || '';
    $$('#tpLogExs .tp-w').forEach(function (el) { logState.entries[+el.dataset.ex].sets[+el.dataset.set].weight = toNumOrNull(el.value); });
    $$('#tpLogExs .tp-r').forEach(function (el) { logState.entries[+el.dataset.ex].sets[+el.dataset.set].reps = toNumOrNull(el.value); });
    $$('#tpLogExs .tp-rpe').forEach(function (el) { logState.entries[+el.dataset.ex].sets[+el.dataset.set].rpe = toNumOrNull(el.value); });
    $$('#tpLogExs .tp-d').forEach(function (el) { logState.entries[+el.dataset.ex].sets[+el.dataset.set].done = el.checked; });
  }

  function requestCloseLog() {
    if (!logState) { hideLogDialog(); return; }
    if (logState.mode === 'active') {
      if (!window.confirm('还没点「完成并保存」，确定放弃本次记录吗？')) return;
    }
    closeLogDialog();
  }
  function hideLogDialog() {
    stopLogTimer();
    hideModal(document.getElementById('tpLogDialog'));
  }
  function closeLogDialog() {
    hideLogDialog();
    logState = null;
  }

  function collectLogEntries() {
    return logState.entries.map(function (ex) {
      return {
        name: ex.name,
        orig: ex.orig || ex.name,
        tag: ex.tag || '',
        sets: ex.sets.map(function (s) {
          return { weight: s.weight, reps: s.reps, rpe: s.rpe, done: !!s.done };
        })
      };
    });
  }

  function saveLog() {
    if (!logState || !currentUser) return;
    syncLogFromDom();
    var btn = document.getElementById('tpLogSave');
    if (btn) { btn.disabled = true; }
    var wasActive = logState.mode === 'active';
    var dur = logState.durationSec || null;
    var startedAt = logState.startedAt || null;
    var finishedAt = logState.finishedAt || null;
    if (wasActive) {
      dur = Math.max(1, Math.floor((Date.now() - logStartedAt) / 1000));
      startedAt = new Date(logStartedAt).toISOString();
      finishedAt = new Date().toISOString();
    }
    var payload = {
      user_id: currentUser.id,
      plan_id: logState.plan.id,
      plan_title: logState.plan.title,
      week: logState.week,
      day: logState.day,
      day_title: logState.dayTitle,
      trained_on: logState.dateStr || todayStr(),
      entries: collectLogEntries(),
      note: (logState.note && logState.note.trim()) || null,
      unit: logState.unit,
      duration_sec: dur,
      started_at: startedAt,
      finished_at: finishedAt
    };
    sb.from('sessions').upsert(payload, { onConflict: 'user_id,plan_id,week,day' }).select('id').then(function (res) {
      if (btn) btn.disabled = false;
      if (res && res.error) { toast('保存失败：' + (res.error.message || '未知错误')); return; }
      var doneDur = dur;
      closeLogDialog();
      toast(wasActive ? ('已保存训练记录 · 用时 ' + fmtDuration(doneDur) + ' ✓') : '已保存修改 ✓');
      statusKey = null;
      refreshStatus(true);
    }).catch(function (err) {
      if (btn) btn.disabled = false;
      toast('保存失败：' + (err && err.message ? err.message : '网络错误'));
    });
  }

  function deleteLog() {
    if (!logState || !logState.existingId) return;
    if (!window.confirm('确定删除这次训练记录吗？')) return;
    sb.from('sessions').delete().eq('id', logState.existingId).then(function (res) {
      if (res && res.error) { toast('删除失败：' + (res.error.message || '未知错误')); return; }
      closeLogDialog();
      toast('已删除这条记录');
      statusKey = null;
      refreshStatus(true);
    });
  }

  /* ---------------- auth state ---------------- */
  function handleSession(session) {
    var user = session && session.user ? session.user : null;
    currentUser = user;
    adminFlag = false;
    renderWidget();
    if (user) refreshAdmin();
    if (currentPlan() && document.getElementById('main')) {
      if (needsInjection()) injectDayButtons();
      if (user) refreshStatus(true);
      else { statusMap = {}; statusKey = null; applyStatus(); }
    }
    authCbs.forEach(function (cb) { try { cb(user); } catch (e) {} });
    if (user && pendingAfterLogin) {
      var fn = pendingAfterLogin;
      pendingAfterLogin = null;
      setTimeout(fn, 80);
    }
  }

  /* ---------------- bind events ---------------- */
  function bindUi() {
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('#tpLoginBtn')) { openAuth(''); return; }
      if (t.closest('#tpLogoutBtn')) {
        sb.auth.signOut().then(function () { toast('已退出登录'); });
        return;
      }
      var logBtn = t.closest('.tp-log-btn');
      if (logBtn) {
        e.preventDefault();
        var card = logBtn.closest('.day-card');
        if (card) openLogDialog(card);
        return;
      }
    });

    var authDlg = document.getElementById('tpAuthDialog');
    if (authDlg) {
      document.getElementById('tpAuthClose').addEventListener('click', closeAuth);
      $$('#tpAuthDialog [data-auth-mode]').forEach(function (b) {
        b.addEventListener('click', function () { setAuthMode(b.getAttribute('data-auth-mode')); setAuthMsg(''); });
      });
      document.getElementById('tpAuthForm').addEventListener('submit', submitAuth);
      authDlg.addEventListener('click', function (e) { if (e.target === authDlg) closeAuth(); });
      authDlg.addEventListener('close', function () { if (!currentUser) pendingAfterLogin = null; });
    }

    var logDlg = document.getElementById('tpLogDialog');
    if (logDlg) {
      document.getElementById('tpLogClose').addEventListener('click', requestCloseLog);
      document.getElementById('tpLogCancel').addEventListener('click', requestCloseLog);
      document.getElementById('tpLogSave').addEventListener('click', saveLog);
      document.getElementById('tpLogDelete').addEventListener('click', deleteLog);
      logDlg.addEventListener('click', function (e) { if (e.target === logDlg) requestCloseLog(); });
      logDlg.addEventListener('cancel', function (e) { e.preventDefault(); requestCloseLog(); });

      var body = document.getElementById('tpLogBody');
      body.addEventListener('input', function (e) {
        var t = e.target;
        if (!t) return;
        if (t.id === 'tpLogNote') { if (logState) logState.note = t.value; return; }
        if (t.id === 'tpLogDate') { if (logState) logState.dateStr = t.value; return; }
        if (t.classList.contains('tp-swap-search')) {
          var panel = t.closest('.tp-swap-panel');
          var kw = (t.value || '').trim().toLowerCase();
          if (panel) $$('.tp-lib-chips .tp-chip-btn', panel).forEach(function (ch) {
            var nm = (ch.getAttribute('data-name') || '').toLowerCase();
            ch.style.display = (!kw || nm.indexOf(kw) >= 0) ? '' : 'none';
          });
          return;
        }
        if (!t.dataset || t.dataset.ex == null || !logState) return;
        var ex = logState.entries[+t.dataset.ex], s = ex.sets[+t.dataset.set];
        if (t.classList.contains('tp-w')) s.weight = toNumOrNull(t.value);
        else if (t.classList.contains('tp-r')) s.reps = toNumOrNull(t.value);
        else if (t.classList.contains('tp-rpe')) s.rpe = toNumOrNull(t.value);
      });
      body.addEventListener('change', function (e) {
        var t = e.target;
        if (t && t.classList && t.classList.contains('tp-d') && logState) {
          var ex = logState.entries[+t.dataset.ex], s = ex.sets[+t.dataset.set];
          s.done = t.checked;
          var row = t.closest('.tp-set-row');
          if (row) row.classList.toggle('done', t.checked);
        }
      });
      body.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('button[data-act]') : null;
        if (!btn || !logState) return;
        var act = btn.getAttribute('data-act');
        var exEl = btn.closest('.tp-ex');
        var i = +exEl.dataset.ex;
        syncLogFromDom();
        if (act === 'swap') {
          logState.entries.forEach(function (x, j) { x.openSwap = (j === i) ? !x.openSwap : false; });
          renderLogExs();
          if (logState.entries[i].openSwap) {
            var inp = $('#tpLogExs .tp-ex[data-ex="' + i + '"] .tp-swap-search');
            if (inp) setTimeout(function () { inp.focus(); }, 30);
          }
        } else if (act === 'pick') {
          logState.entries[i].name = btn.getAttribute('data-name');
          logState.entries[i].openSwap = false;
          renderLogExs();
        } else if (act === 'restore') {
          logState.entries[i].name = logState.entries[i].orig;
          logState.entries[i].openSwap = false;
          renderLogExs();
        } else if (act === 'closeswap') {
          logState.entries[i].openSwap = false;
          renderLogExs();
        } else if (act === 'custom') {
          var inp2 = exEl.querySelector('.tp-swap-input');
          var v = inp2 ? inp2.value.trim() : '';
          if (!v) { if (inp2) inp2.focus(); return; }
          logState.entries[i].name = v;
          logState.entries[i].openSwap = false;
          renderLogExs();
        }
      });
    }
  }

  /* ---------------- init ---------------- */
  function init() {
    injectUi();
    bindUi();
    renderWidget();
    if (currentPlan()) setupPlanPage();
    loadLibrary();
    sb.auth.getSession().then(function (res) {
      handleSession(res && res.data ? res.data.session : null);
    }).catch(function () { handleSession(null); });
    sb.auth.onAuthStateChange(function (ev, session) {
      if (ev === 'INITIAL_SESSION') return;
      handleSession(session);
    });
  }

  window.TP = {
    client: sb,
    getUser: function () { return currentUser; },
    isAdmin: isAdmin,
    refreshAdmin: refreshAdmin,
    onAuth: function (cb) { authCbs.push(cb); try { cb(currentUser); } catch (e) {} },
    openAuth: openAuth,
    toast: toast,
    fmtDuration: fmtDuration
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
