/* Supabase client + shared state + auth + data access. */
const cfg = window.APP_CONFIG || {};
export const sb = (cfg.SUPABASE_URL && cfg.SUPABASE_KEY && window.supabase)
  ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY)
  : null;

export const state = {
  ready: false,
  user: null,
  admin: false,
  unit: localStorage.getItem('tp_unit') || 'kg',
  program: null,      // active cursor row {program_id, program_title, week, day}
  prs: {},            // lift -> {weight, unit, achieved_on}
  bodyweight: [],     // logs desc
  library: [],        // exercises
  sessions: []        // history desc
};

const subs = [];
export function subscribe(fn) { subs.push(fn); }
export function emit() { subs.forEach(function (f) { try { f(state); } catch (e) {} }); }

export function setUnit(u) {
  state.unit = (u === 'lbs') ? 'lbs' : 'kg';
  localStorage.setItem('tp_unit', state.unit);
  emit();
}

/* ---------------- auth ---------------- */
export async function initAuth() {
  if (!sb) { state.ready = true; emit(); return; }
  try {
    const res = await sb.auth.getSession();
    await applySession(res && res.data ? res.data.session : null);
  } catch (e) { await applySession(null); }
  sb.auth.onAuthStateChange(function (ev, session) {
    if (ev === 'INITIAL_SESSION') return;
    applySession(session);
  });
  state.ready = true;
  emit();
}

async function applySession(session) {
  state.user = (session && session.user) ? session.user : null;
  state.admin = false;
  if (state.user) {
    await refreshAdmin();
    await loadUserData();
  } else {
    state.program = null; state.prs = {}; state.bodyweight = []; state.sessions = [];
  }
  emit();
}

export async function refreshAdmin() {
  if (!sb || !state.user) { state.admin = false; return false; }
  try { const r = await sb.rpc('is_admin'); state.admin = (r && r.data === true); }
  catch (e) { state.admin = false; }
  return state.admin;
}

export function signIn(email, password) { return sb.auth.signInWithPassword({ email, password }); }
export function signUp(email, password) { return sb.auth.signUp({ email, password }); }
export function signOut() { return sb.auth.signOut(); }

/* ---------------- loaders ---------------- */
export async function loadUserData() {
  await Promise.all([loadProgram(), loadPRs(), loadBodyweight(), loadSessions(), loadLibrary()]);
}
export async function loadProgram() {
  const r = await sb.from('user_programs').select('*').maybeSingle();
  state.program = (r && !r.error) ? (r.data || null) : null;
}
export async function loadPRs() {
  const r = await sb.from('prs').select('*');
  const m = {}; ((r && r.data) || []).forEach(function (x) { m[x.lift] = x; });
  state.prs = m;
}
export async function loadBodyweight() {
  const r = await sb.from('bodyweight_logs').select('*')
    .order('logged_on', { ascending: false }).order('created_at', { ascending: false });
  state.bodyweight = (r && r.data) || [];
}
export async function loadSessions() {
  const r = await sb.from('sessions').select('*')
    .order('trained_on', { ascending: false }).order('created_at', { ascending: false });
  state.sessions = (r && r.data) || [];
}
export async function loadLibrary() {
  const r = await sb.from('exercises').select('id,name,category,sort')
    .order('sort', { ascending: true }).order('name', { ascending: true });
  state.library = (r && r.data) || [];
}

/* ---------------- mutations ---------------- */
export async function setActiveProgram(programId, title) {
  const payload = { user_id: state.user.id, program_id: programId, program_title: title, week: 1, day: 1 };
  const r = await sb.from('user_programs').upsert(payload, { onConflict: 'user_id' }).select().maybeSingle();
  if (r && !r.error && r.data) state.program = r.data;
  return r;
}
export async function updateCursor(week, day) {
  if (!state.program || !state.user) return { error: null };
  const r = await sb.from('user_programs').update({ week, day }).eq('user_id', state.user.id).select().maybeSingle();
  if (r && !r.error && r.data) state.program = r.data;
  return r;
}
export async function saveSession(payload) {
  return sb.from('sessions').upsert(payload, { onConflict: 'user_id,plan_id,week,day' }).select('id');
}
export async function deleteSession(id) {
  const r = await sb.from('sessions').delete().eq('id', id);
  if (r && !r.error) state.sessions = state.sessions.filter(function (s) { return s.id !== id; });
  return r;
}
export async function upsertPR(lift, weight, unit, achievedOn) {
  const payload = { user_id: state.user.id, lift, weight, unit, achieved_on: achievedOn };
  const r = await sb.from('prs').upsert(payload, { onConflict: 'user_id,lift' }).select().maybeSingle();
  if (r && !r.error && r.data) state.prs[lift] = r.data;
  return r;
}
export async function addBodyweight(weight, unit, loggedOn) {
  const r = await sb.from('bodyweight_logs')
    .insert({ user_id: state.user.id, weight, unit, logged_on: loggedOn }).select().maybeSingle();
  if (r && !r.error && r.data) {
    state.bodyweight.unshift(r.data);
    state.bodyweight.sort(function (a, b) { return (b.logged_on || '').localeCompare(a.logged_on || ''); });
  }
  return r;
}
export async function deleteBodyweight(id) {
  const r = await sb.from('bodyweight_logs').delete().eq('id', id);
  if (r && !r.error) state.bodyweight = state.bodyweight.filter(function (x) { return x.id !== id; });
  return r;
}
export async function addExercise(name, category, sort) {
  const r = await sb.from('exercises').insert({ name, category, sort }).select('id,name,category,sort');
  if (r && !r.error) await loadLibrary();
  return r;
}
export async function updateExercise(id, patch) {
  const r = await sb.from('exercises').update(patch).eq('id', id);
  if (r && !r.error) await loadLibrary();
  return r;
}
export async function deleteExercise(id) {
  const r = await sb.from('exercises').delete().eq('id', id);
  if (r && !r.error) await loadLibrary();
  return r;
}