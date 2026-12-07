// Shared helpers: DOM, notifications, theme, login session
// Named byId (and not $) to avoid clashing with the dashboard script
const byId = (id) => document.getElementById(id);

function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props); // textContent: no HTML injection
  children.forEach((c) => e.append(c));
  return e;
}

function toast(msg, isError = false) {
  const t = el('div', { className: 'toast' + (isError ? ' err' : ''), textContent: msg });
  t.setAttribute('role', 'status');
  document.body.append(t);
  setTimeout(() => t.remove(), 3500);
}

const initials = (name) =>
  String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

// Light / dark theme (remembered when the browser allows it)
function applyTheme(dark) {
  document.body.classList.toggle('dark', dark);
  const btn = byId('themeToggle');
  if (btn) { btn.innerHTML = `<i data-lucide="${dark ? 'sun' : 'moon'}"></i>`; if (window.lucide) lucide.createIcons(); }
}
function initTheme() {
  let dark = false;
  try { dark = localStorage.getItem('theme') === 'dark'; } catch {}
  applyTheme(dark);
  const btn = byId('themeToggle');
  if (btn) btn.addEventListener('click', () => {
    const d = !document.body.classList.contains('dark');
    applyTheme(d);
    try { localStorage.setItem('theme', d ? 'dark' : 'light'); } catch {}
  });
}

// Checks the login session with the Node.js server (/api/me), fills the page with the
// user's name and role, and hides admin-only links. Not logged in -> back to the login page.
async function requireUser(opts = {}) {
  let user = { name: 'Utilisateur', role: 'user' };
  try {
    const r = await fetch('/api/me', { credentials: 'same-origin' });
    if (r.status === 401) { location.replace('index.html'); return null; }
    if (r.ok) user = await r.json();
  } catch { /* server unreachable: keep the page usable */ }
  const roleLabel = user.role === 'admin' ? 'Administrateur' : 'Utilisateur';
  document.querySelectorAll('[data-user-name]').forEach((n) => (n.textContent = user.name));
  document.querySelectorAll('[data-user-role]').forEach((n) => (n.textContent = roleLabel));
  document.querySelectorAll('[data-user-initials]').forEach((n) => (n.textContent = initials(user.name)));
  document.querySelectorAll('[data-admin-only]').forEach((n) => (n.hidden = user.role !== 'admin'));
  const menu = byId('mobileMenu');
  if (menu && opts.menu !== false) menu.addEventListener('click', () => byId('sidebar').classList.toggle('open'));
  if (opts.theme !== false) initTheme();
  if (window.lucide) lucide.createIcons();
  return user;
}
