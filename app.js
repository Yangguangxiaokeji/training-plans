/* Training Plans · shared app: Supabase auth + workout logging (MVP) */
(function () {
  'use strict';
  var cfg = window.APP_CONFIG || {};
  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_KEY || !window.supabase) return;

  var sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY);

  var currentUser = null;
  var authCbs = [];
  var pendingAfterLogin = null;
  var pendingDay = null;
  var authMode = 'login';
  var statusKey = null;
  var statusMap = {};
  var logState = null;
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
  function fmtNum(v) { var n = Math.round(v * 10) / 10; return Math.floor(n) === n ? String(n) : n.toFixed(1); }

  function toast(msg) {
    var el = document.getElementById('tpToast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2600);
  }

  function currentPlan() {
    var file = (location.pathname.split('/').pop() || 'index.html');
    if (PLANS_BY_FILE[file]) return PLANS_BY_FILE[file];
    if (file === '' || file === 'index.html' || file === 'history.html') return null;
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
        for (var i = 0; i < setsN; i++) sets.push({ weight: wt, reps: repsPrefill, done: false });
      });
      if (sets.length) {
        exs.push({
          name: nameEl ? nameEl.textContent.trim() : '动作',
          tag: tagEl ? tagEl.textContent.trim() : '',
          sets: sets
        });
      }
    });
    return exs;
  }

  function normEntries(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.map(function (ex) {
      var sets = Array.isArray(ex.sets) ? ex.sets.map(function (s) {
        return {
          weight: (typeof s.weight === 'number' && isFinite(s.weight)) ? s.weight : null,
          reps: (typeof s.reps === 'number' && isFinite(s.reps)) ? s.reps : null,
          done: !!s.done
        };
      }) : [];
      return { name: String(ex.name || '动作'), tag: ex.tag ? String(ex.tag) : '', sets: sets };
    });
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
            '<div>' +
              '<div class="tp-kicker">WORKOUT LOG</div>' +
              '<h3 id="tpLogTitle">记录训练</h3>' +
              '<p id="tpLogSub"></p>' +
            '</div>' +
            '<button type="button" class="tp-x" id="tpLogClose" aria-label="关闭">×</button>' +
          '</div>' +
          '<div class="tp-dlg-body" id="tpLogBody"></div>' +
          '<div class="tp-dlg-foot">' +
            '<button type="button" class="tp-btn danger" id="tpLogDelete" style="display:none">删除本次记录</button>' +
            '<span class="tp-spacer"></span>' +
            '<button type="button" class="tp-btn" id="tpLogCancel">取消</button>' +
            '<button type="button" class="tp-btn primary" id="tpLogSave">保存训练</button>' +
          '</div>' +
        '</div>' +
      '</dialog>' +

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
      btn.title = '记录这次训练（重量 / 次数 / 完成）';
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

    document.getElementById('tpLogTitle').textContent = '第 ' + week + ' 周 · DAY ' + day + ' · ' + dayTitle;
    document.getElementById('tpLogSub').textContent = plan.title + ' · 正在读取…';
    document.getElementById('tpLogBody').innerHTML = '<div style="padding:26px 0;text-align:center;color:#7b776c;font-size:13px">加载中…</div>';
    document.getElementById('tpLogDelete').style.display = 'none';
    document.getElementById('tpLogSave').disabled = true;
    showModal(dlg);

    sb.from('sessions').select('*').eq('plan_id', plan.id).eq('week', week).eq('day', day).maybeSingle().then(function (res) {
      var data = res && !res.error ? res.data : null;
      var entries, dateVal = todayStr(), note = '', existingId = null;
      if (data) {
        entries = normEntries(data.entries);
        dateVal = data.trained_on || dateVal;
        note = data.note || '';
        existingId = data.id || null;
        unit = data.unit || unit;
      } else {
        entries = parseDayCard(card);
      }
      logState = { plan: plan, week: week, day: day, dayTitle: dayTitle, unit: unit, entries: entries, existingId: existingId };
      renderLogDialog(dateVal, note);
    }).catch(function () {
      logState = { plan: plan, week: week, day: day, dayTitle: dayTitle, unit: unit, entries: parseDayCard(card), existingId: null };
      renderLogDialog(todayStr(), '');
    });
  }

  function renderLogDialog(dateVal, note) {
    var st = logState;
    if (!st) return;
    document.getElementById('tpLogTitle').textContent = '第 ' + st.week + ' 周 · DAY ' + st.day + ' · ' + st.dayTitle;
    document.getElementById('tpLogSub').textContent = st.plan.title + ' · 重量单位 ' + st.unit + ' · 按实际做的填，做完打勾';
    var html = '';
    html += '<div class="tp-log-meta">' +
      '<label>日期<input type="date" id="tpLogDate" value="' + esc(dateVal) + '"></label>' +
      '<label class="tp-note">备注（选填）<input type="text" id="tpLogNote" maxlength="200" placeholder="状态、体重、睡眠…" value="' + esc(note || '') + '"></label>' +
    '</div>';

    if (!st.entries.length) {
      html += '<div style="padding:20px 0;text-align:center;color:#7b776c;font-size:13px">这个训练日没有可记录的动作。</div>';
    }
    st.entries.forEach(function (ex, ei) {
      html += '<div class="tp-ex">' +
        '<div class="tp-ex-head"><span class="tp-ex-name">' + esc(ex.name) + '</span>' +
        (ex.tag ? '<span class="tp-tag">' + esc(ex.tag) + '</span>' : '') + '</div>' +
        '<div class="tp-sets">' +
          '<div class="tp-set-row tp-set-head"><span></span><span>重量（' + esc(st.unit) + '）</span><span>次数</span><span>完成</span></div>';
      ex.sets.forEach(function (s, si) {
        html += '<div class="tp-set-row">' +
          '<span class="tp-set-idx">' + (si + 1) + '</span>' +
          '<input class="tp-in tp-w" data-ex="' + ei + '" data-set="' + si + '" type="number" inputmode="decimal" step="0.5" min="0" placeholder="重量" value="' + (s.weight != null ? esc(s.weight) : '') + '">' +
          '<input class="tp-in tp-r" data-ex="' + ei + '" data-set="' + si + '" type="number" inputmode="numeric" step="1" min="0" placeholder="次数" value="' + (s.reps != null ? esc(s.reps) : '') + '">' +
          '<label class="tp-check"><input type="checkbox" class="tp-d" data-ex="' + ei + '" data-set="' + si + '"' + (s.done ? ' checked' : '') + '></label>' +
        '</div>';
      });
      html += '</div></div>';
    });

    document.getElementById('tpLogBody').innerHTML = html;
    document.getElementById('tpLogDelete').style.display = st.existingId ? '' : 'none';
    document.getElementById('tpLogSave').disabled = !st.entries.length;
  }

  function closeLogDialog() { hideModal(document.getElementById('tpLogDialog')); }

  function collectLogEntries() {
    if (!logState) return [];
    return logState.entries.map(function (ex, ei) {
      var sets = ex.sets.map(function (s, si) {
        var wEl = document.querySelector('#tpLogBody .tp-w[data-ex="' + ei + '"][data-set="' + si + '"]');
        var rEl = document.querySelector('#tpLogBody .tp-r[data-ex="' + ei + '"][data-set="' + si + '"]');
        var dEl = document.querySelector('#tpLogBody .tp-d[data-ex="' + ei + '"][data-set="' + si + '"]');
        var w = wEl ? parseFloat(wEl.value) : NaN;
        var r = rEl ? parseInt(rEl.value, 10) : NaN;
        return {
          weight: (isFinite(w) && w >= 0) ? Math.round(w * 100) / 100 : null,
          reps: (isFinite(r) && r >= 0) ? r : null,
          done: !!(dEl && dEl.checked)
        };
      });
      return { name: ex.name, tag: ex.tag || '', sets: sets };
    });
  }

  function saveLog() {
    if (!logState || !currentUser) return;
    var btn = document.getElementById('tpLogSave');
    if (btn) { btn.disabled = true; btn.textContent = '保存中…'; }
    var dateEl = document.getElementById('tpLogDate');
    var noteEl = document.getElementById('tpLogNote');
    var entries = collectLogEntries();
    var payload = {
      user_id: currentUser.id,
      plan_id: logState.plan.id,
      plan_title: logState.plan.title,
      week: logState.week,
      day: logState.day,
      day_title: logState.dayTitle,
      trained_on: (dateEl && dateEl.value) || todayStr(),
      entries: entries,
      note: (noteEl && noteEl.value.trim()) || null,
      unit: logState.unit
    };
    sb.from('sessions').upsert(payload, { onConflict: 'user_id,plan_id,week,day' }).select('id').then(function (res) {
      if (btn) { btn.disabled = false; btn.textContent = '保存训练'; }
      if (res && res.error) {
        toast('保存失败：' + (res.error.message || '未知错误'));
        return;
      }
      if (logState && res && res.data && res.data[0]) logState.existingId = res.data[0].id;
      closeLogDialog();
      toast('已保存训练记录 ✓');
      statusKey = null;
      refreshStatus(true);
    }).catch(function (err) {
      if (btn) { btn.disabled = false; btn.textContent = '保存训练'; }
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
    var wasUser = currentUser;
    currentUser = user;
    renderWidget();
    if (currentPlan() && document.getElementById('main')) {
      if (needsInjection()) injectDayButtons();
      if (user) refreshStatus(!wasUser || true);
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
      document.getElementById('tpLogClose').addEventListener('click', closeLogDialog);
      document.getElementById('tpLogCancel').addEventListener('click', closeLogDialog);
      document.getElementById('tpLogSave').addEventListener('click', saveLog);
      document.getElementById('tpLogDelete').addEventListener('click', deleteLog);
      logDlg.addEventListener('click', function (e) { if (e.target === logDlg) closeLogDialog(); });
    }
  }

  /* ---------------- init ---------------- */
  function init() {
    injectUi();
    bindUi();
    renderWidget();
    if (currentPlan()) setupPlanPage();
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
    onAuth: function (cb) { authCbs.push(cb); try { cb(currentUser); } catch (e) {} },
    openAuth: openAuth,
    toast: toast
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
