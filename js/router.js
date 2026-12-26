/* Minimal hash router. Routes register {render(params)->html, mount(root,params), unmount()}. */
let root = null, chromeFn = null, prev = null, current = 'plan';
const routes = {};

export function init(rootEl, chrome) {
  root = rootEl; chromeFn = chrome;
  window.addEventListener('hashchange', render);
}
export function register(name, handler) { routes[name] = handler; }
export function name() { return current; }
export function go(path) {
  const target = '#/' + path;
  if (location.hash === target) render();
  else location.hash = target;
}
export function refresh() { render(); }

export function render() {
  if (!root) return;
  const h = location.hash.replace(/^#\/?/, '');
  const parts = h.split('/');
  const n = parts[0] || 'plan';
  const params = parts.slice(1);
  const handler = routes[n] || routes.plan;
  current = routes[n] ? n : 'plan';
  if (prev && prev.unmount) { try { prev.unmount(); } catch (e) {} }
  const page = document.createElement('div');
  page.className = 'page';
  page.innerHTML = handler.render(params);
  root.textContent = '';
  root.appendChild(page);
  if (handler.mount) { try { handler.mount(page, params); } catch (e) { console.error(e); } }
  prev = handler;
  if (chromeFn) chromeFn(current);
  window.scrollTo(0, 0);
}