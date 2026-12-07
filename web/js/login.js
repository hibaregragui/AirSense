// Login page: sends the form to the Node.js server (POST /api/login), which checks MySQL.
const form = document.getElementById('loginForm');
const errorBox = document.getElementById('loginError');
const button = document.getElementById('loginBtn');

// already logged in? go straight to the dashboard
fetch('/api/me', { credentials: 'same-origin' })
  .then((r) => { if (r.ok) location.replace('dashboard.html'); })
  .catch(() => {});

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  errorBox.textContent = '';
  const username = form.username.value.trim();
  const password = form.password.value;
  if (!username || !password) { errorBox.textContent = 'Saisissez votre nom d\'utilisateur et votre mot de passe.'; return; }

  button.disabled = true;
  try {
    const r = await fetch('/api/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const data = await r.json().catch(() => ({}));
    if (r.ok) { location.replace('dashboard.html'); return; }
    errorBox.textContent = data.error || 'Connexion impossible.';
    form.password.value = '';
    form.password.focus();
  } catch {
    errorBox.textContent = 'Serveur injoignable. Vérifiez que le pont Node.js est lancé.';
  }
  button.disabled = false;
});
