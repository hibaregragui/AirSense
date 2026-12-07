// ---------- Interface: helpers, state, rendering, charts ----------
const $ = byId;                      // byId comes from common.js
const OFFLINE_AFTER_S = 30;
const state = { temperature: null, humidity: null, co2: null, gas: null, co: null,
                online: false, lastTime: null, history: [], alerts: [] };
const num = (v, d = 0) => (v == null || isNaN(v) ? '--' : Number(v).toFixed(d));
const clock = (t) => new Date(t).toLocaleTimeString('fr-FR');

// One entry per sensor: state key, key in a history row, label, unit, decimals, chart colour
const SENSORS = [
  { key: 'temperature', hist: 'temperature', unit: '°C',   digits: 1, color: '#a54619' },
  { key: 'humidity',    hist: 'humidite',    unit: '% RH', digits: 1, color: '#087568' },
  { key: 'co2',         hist: 'co2',         unit: 'ppm',  digits: 0, color: '#3453bb' },
  { key: 'gas',         hist: 'qualite_air', unit: 'raw*', digits: 0, color: '#6d3fb0' },
  { key: 'co',          hist: 'co',          unit: 'ppm',  digits: 1, color: '#946200' },
];
const RANGES = { '1h': 3600e3, '6h': 6 * 3600e3, '24h': 24 * 3600e3, '7d': 7 * 24 * 3600e3, live: 60e3 };
let range = 'live';
const charts = {};
const compactScreen = matchMedia('(max-width: 760px)');

// ---------- Air monitor: state and name mapping ----------
// The monitor's names -> the dashboard's sensor keys
const MON_TO_KEY = { temperature: 'temperature', humidity: 'humidity', mq135: 'co2', mq6: 'gas', mq7: 'co' };
const KEY_TO_MON = Object.fromEntries(Object.entries(MON_TO_KEY).map(([m, k]) => [k, m]));
const KEY_LABEL = { temperature: 'Temperature', humidity: 'Humidity', co2: 'CO₂', gas: 'Gas (MQ-6)', co: 'CO' };
const monLabel = (v) => KEY_LABEL[MON_TO_KEY[v]] || v;
// The forecaster cannot start before it has 50 training examples = 53 readings,
// even if the monitor is configured with a smaller referenceSize.
const MIN_TO_START = 53;
const mon = { phase: null, collected: 0, needed: 0, faults: 0, anomaly: false, alert: false,
              flagged: [], next: null, batch: null, preds: [] };

const fullDate = (t) => { const d = new Date(t); return t && !isNaN(d) ? d.toLocaleString() : '—'; };

function initCharts() {
  if (!window.Chart) return;
  Chart.defaults.font.family = 'Inter, system-ui, sans-serif';
  Chart.defaults.color = '#566479';
  SENSORS.forEach((s) => {
    charts[s.key] = new Chart($('chart-' + s.key), {
      type: 'line',
      data: { datasets: [{
        label: s.unit, data: [], borderColor: s.color, pointBackgroundColor: s.color,
        fill: 'start', pointRadius: 0, pointHoverRadius: 4, borderWidth: 2.25, tension: 0,
        backgroundColor: ({ chart }) => {
          const { ctx, chartArea } = chart;
          if (!chartArea) return 'transparent';
          const g = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
          g.addColorStop(0, s.color + '1a'); g.addColorStop(1, s.color + '00');
          return g;
        },
      },
      // forecast (dashed) + expected range (upper / lower edge, filled between)
      { label: 'Forecast', data: [], borderColor: s.color, borderDash: [5, 4], borderWidth: 1.5,
        pointRadius: 0, pointHoverRadius: 0, fill: false, tension: 0 },
      { label: 'Range high', data: [], borderWidth: 0, pointRadius: 0, pointHoverRadius: 0, fill: false },
      { label: 'Range low', data: [], borderWidth: 0, pointRadius: 0, pointHoverRadius: 0,
        backgroundColor: s.color + '26', fill: '-1' },
      ] },
      options: {
        animation: false, responsive: true, maintainAspectRatio: false,
        interaction: { mode: 'nearest', intersect: false, axis: 'x' },
        plugins: { legend: { display: false }, tooltip: { filter: (i) => i.datasetIndex === 0, callbacks: {
          title: (t) => `${t[0].formattedValue} ${s.unit}`,
          label: (e) => fullDate(e.parsed.x),
        } } },
        scales: { x: { type: 'linear', ticks: {} }, y: { grace: '10%' } },
      },
    });
  });
}

function timeFormat() {
  const long = range === '24h' || range === '7d';
  return new Intl.DateTimeFormat(undefined, long
    ? { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
    : { hour: 'numeric', minute: '2-digit', ...(range === 'live' ? { second: '2-digit' } : {}) });
}

// Draws the readings kept in state.history that fall inside the selected time range
function updateCharts() {
  if (!window.Chart) return;
  const times = state.history.map((r) => new Date(r.cree_le).getTime());
  const max = Math.max(Date.now(), ...times.filter(isFinite));
  const min = max - RANGES[range];
  const fmt = timeFormat();
  SENSORS.forEach((s) => {
    const chart = charts[s.key];
    if (!chart) return;
    const pts = state.history
      .map((r, i) => ({ x: times[i], y: r[s.hist] == null ? NaN : Number(r[s.hist]) }))
      .filter((p) => isFinite(p.x) && isFinite(p.y) && p.x >= min && p.x <= max);
    const x = chart.options.scales.x;
    x.min = min; x.max = max;
    x.grid = { display: !compactScreen.matches };
    x.ticks.maxTicksLimit = compactScreen.matches ? 2 : 4;
    x.ticks.callback = (v) => fmt.format(v);
    chart.data.datasets[0].data = pts;
    const mk = KEY_TO_MON[s.key];
    const fp = mon.preds.filter((p) => p.x >= min && p.x <= max && p.predicted[mk] != null);
    chart.data.datasets[1].data = fp.map((p) => ({ x: p.x, y: p.predicted[mk] }));
    chart.data.datasets[2].data = fp.map((p) => ({ x: p.x, y: p.predicted[mk] + p.band[mk] }));
    chart.data.datasets[3].data = fp.map((p) => ({ x: p.x, y: p.predicted[mk] - p.band[mk] }));
    chart.update('none');
    document.querySelector(`[data-plot="${s.key}"] .empty`).hidden = pts.length > 0;
  });
}

// Instant measure cards
function renderMetrics() {
  let detected = 0;
  SENSORS.forEach((s) => {
    const v = state[s.key];
    const has = v != null && !isNaN(v);
    const on = has && state.online;
    if (on) detected++;
    const card = document.querySelector(`[data-sensor="${s.key}"]`);
    card.querySelector('.js-value').textContent = has ? num(v, s.digits) : '—';
    card.querySelector('.js-unit').hidden = !has;
    const badge = card.querySelector('.js-badge');
    const flagged = on && mon.phase === 'running' && mon.flagged.includes(s.key);
    badge.textContent = flagged ? 'Unusual' : on ? 'Detected' : 'Not detected';
    badge.className = 'badge js-badge ' + (flagged ? (mon.alert ? 'red' : 'amber') : on ? 'green' : 'amber');
    card.querySelector('.js-pred').textContent = predText(s);
    card.querySelector('.js-foot').textContent = has ? `Sampled: ${fullDate(state.lastTime)}` : 'No current reading';
  });
  $('detectedCount').textContent = `${detected} of ${SENSORS.length} detected`;
}

const levelClass = (n) => {
  n = String(n || '').toUpperCase();
  return n === 'INFO' || n === 'OK' ? 'green' : /ALARM|ALERT|DANGER|CRIT/.test(n) ? 'red' : 'amber';
};

function renderReadings() {
  $('lastUpdate').textContent = state.lastTime ? clock(state.lastTime) : '--:--:--';
  $('readingCount').textContent = state.history.length;

  if (state.history.length) {
    $('historyBody').replaceChildren(...state.history.slice().reverse().map((r) =>
      el('tr', {}, ...[clock(r.cree_le), `${num(r.temperature, 1)} °C`, `${num(r.humidite, 1)} %`,
        `${num(r.co2)} ppm`, num(r.qualite_air), `${num(r.co, 1)} ppm`]
        .map((t) => el('td', { textContent: t })),
        el('td', {}, el('span', { className: 'badge ' + levelClass(r.niveau), textContent: r.niveau })))));
  }
  updateCharts();
  renderStatus();
}

function renderStatus() {
  const on = state.online;
  $('dataMode').textContent = on ? 'LIVE DATA' : 'NO DATA';
  $('deviceBadge').className = 'badge ' + (on ? 'green' : 'amber');
  $('deviceBadge').textContent = on ? 'Online' : 'Offline';
  $('deviceFootText').textContent = on ? 'Connected' : 'Not connected';
  $('alertCount').textContent = state.alerts.length;
  renderMetrics();
}

function renderActivity() {
  $('activityList').replaceChildren(...state.alerts.map((a) =>
    el('div', { className: 'alert-item' },
      el('span', { className: 'badge ' + levelClass(a.niveau), textContent: a.niveau }),
      el('strong', { textContent: a.message }),
      el('time', { textContent: clock(a.cree_le) }))));
}

// ---------- Air monitor: rendering ----------
function predText(s) {
  if (mon.phase === 'learning') return 'Next: learning…';
  const mk = KEY_TO_MON[s.key];
  const p = mon.next && mon.next.predicted && mon.next.predicted[mk];
  const b = mon.next && mon.next.band && mon.next.band[mk];
  return p == null ? 'Next: —' : `Next: ${num(p, s.digits)} ± ${num(b, s.digits)} ${s.unit}`;
}

const sumFaults = (f) => Object.values(f || {}).reduce((a, n) => a + (Number(n) || 0), 0);

function renderMonitor() {
  const learning = mon.phase === 'learning', running = mon.phase === 'running';
  const pb = $('monPhaseBadge');
  pb.textContent = learning ? 'Learning' : running ? 'Active' : 'Waiting';
  pb.className = 'badge ' + (learning ? 'blue' : running ? 'green' : 'amber');

  const pct = learning && mon.needed ? Math.min(100, Math.round(100 * mon.collected / mon.needed)) : 0;
  $('monProgress').hidden = !learning;
  $('monProgressBar').style.width = pct + '%';
  $('monPhaseText').textContent = learning
    ? `Learning what is normal for this room: ${mon.collected} of ${mon.needed} readings (${pct}%). Forecasts start after that.`
    : running ? 'Comparing each reading with the learned normal and with its forecast.'
    : 'Waiting for data from the monitor.';

  const ab = $('monAnomalyBadge');
  ab.textContent = !running ? 'Not active' : mon.alert ? 'Alert' : mon.anomaly ? 'Unusual' : 'Normal';
  ab.className = 'badge ' + (!running ? '' : mon.alert ? 'red' : mon.anomaly ? 'amber' : 'green');

  $('monFlagged').textContent = running && mon.flagged.length ? mon.flagged.map((k) => KEY_LABEL[k]).join(', ') : 'None';
  $('monFaults').textContent = mon.faults;
  const b = mon.batch;
  $('monBatch').textContent = b ? `${b.size} readings · ${b.anomalies} unusual` : '--';
  $('monModel').textContent = b ? (b.promoted ? 'Updated' : 'Kept (alert in batch)') : '--';

}

// One evaluated reading from the monitor (after the learning phase)
function applyPrediction(rec) {
  if (!rec) return;
  const t = Number(rec.time) || Date.now();
  mon.phase = 'running';
  mon.anomaly = !!rec.anomaly;
  mon.alert = !!rec.alert;
  mon.flagged = (rec.anomalyVars || []).map((v) => MON_TO_KEY[v]).filter(Boolean);
  if (rec.next) mon.next = rec.next;
  if (rec.predicted && rec.band) {
    mon.preds.push({ x: t, predicted: rec.predicted, band: rec.band });
    mon.preds = mon.preds.slice(-30);
  }
  renderMonitor(); renderMetrics(); updateCharts();
}

// "alert" messages: the old flat shape, or the monitor's { data: record }
function alertFromMessage(msg) {
  const d = msg.data;
  if (!d) return { niveau: msg.niveau, message: msg.message, cree_le: msg.cree_le };
  return {
    niveau: 'ALERT',
    message: 'Unusual readings: ' + (d.anomalyVars || []).map(monLabel).join(', '),
    cree_le: new Date(Number(d.time) || Date.now()).toISOString(),
  };
}

// ---------- WebSocket : live data from the Node.js bridge (script.js) ----------
const WS_PORT = 8080;                       // must match WS_PORT in the Node script
const WS_HOST = location.hostname || "localhost";

let socket = null;
let wsTimer = null;
let lastReadingAt = 0;

function connectWebSocket() {
  clearTimeout(wsTimer);
  socket = new WebSocket(`wss://${WS_HOST}:${WS_PORT}`);

  socket.onmessage = (event) => {
    let msg;
    try { msg = JSON.parse(event.data); } catch { return; }

    if (msg.type === 'reading') {
      const temperature = msg.temperature;
      const humidite    = msg.humidite;
      const co2         = msg.co2         ?? msg.CO2;
      const co          = msg.co          ?? msg.CO;
      const qualite_air = msg.qualite_air ?? msg.qualiteAir;
      const cree_le     = msg.cree_le     ?? new Date().toISOString();

      state.temperature = temperature;
      state.humidity    = humidite;
      state.co2         = co2;
      state.gas         = qualite_air;
      state.co          = co;
      state.online      = true;
      state.lastTime    = cree_le;
      lastReadingAt     = Date.now();

      state.history.push({
        id: msg.id,
        temperature, humidite,
        co2, co, qualite_air,
        niveau: msg.niveau ?? (co2 > 1000 ? 'ALARM' : 'INFO'),
        cree_le,
      });
      state.history = state.history.slice(-30);
      renderReadings();
    } else if (msg.type === 'prediction') {
      applyPrediction(msg.data);
    } else if (msg.type === 'learning') {
      Object.assign(mon, { phase: 'learning', collected: msg.data.collected, needed: Math.max(msg.data.needed, MIN_TO_START) });
      renderMonitor(); renderMetrics();
    } else if (msg.type === 'fault') {
      mon.faults = sumFaults(msg.data);
      renderMonitor();
    } else if (msg.type === 'batch') {
      mon.batch = msg.data;
      renderMonitor();
    } else if (msg.type === 'state') {          // sent once when this page connects
      const d = msg.data || {};
      if (d.phase === 'learning') Object.assign(mon, { phase: 'learning', collected: d.collected, needed: Math.max(d.needed, MIN_TO_START) });
      else if (d.phase === 'running') {
        mon.phase = 'running';
        if (d.faults) mon.faults = sumFaults(d.faults);
        if (d.latest) applyPrediction({ ...d.latest, next: d.next || undefined });
      }
      renderMonitor(); renderMetrics();
    } else if (msg.type === 'alert') {
      state.alerts.unshift(alertFromMessage(msg));
      state.alerts = state.alerts.slice(0, 5);
      renderStatus();
      renderActivity();
    }
  };
  socket.onclose = () => {
    // if the session has expired the server refuses the connection: go back to the login page
    const retry = () => { wsTimer = setTimeout(connectWebSocket, 3000); };
    fetch('/api/me').then((r) => (r.status === 401 ? (location.href = 'index.html') : retry())).catch(retry);
  };
  socket.onerror = () => socket.close();
}

// Flip to "Offline" if no reading arrives for OFFLINE_AFTER_S seconds
setInterval(() => {
  if (lastReadingAt && Date.now() - lastReadingAt > OFFLINE_AFTER_S * 1000) {
    if (state.online) { state.online = false; renderStatus(); }
  }
}, 5000);

// ---------- Interface interactions ----------

// Time-range buttons
document.querySelectorAll('[data-range]').forEach((btn) => {
  btn.addEventListener('click', () => {
    range = btn.dataset.range;
    document.querySelectorAll('[data-range]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    updateCharts();
  });
});
setInterval(updateCharts, 5000);                    // keeps the time window moving
compactScreen.addEventListener('change', updateCharts);

// Sidebar: icon rail on desktop, drawer on mobile / touch
(function sidebar() {
  const shell = document.querySelector('.shell');
  const toggle = $('nav-toggle');
  const side = $('workspace-sidebar');
  const content = document.querySelector('.workspace-content');
  const open = $('nav-open');
  const mobile = matchMedia('(max-width: 760px), (hover: none) and (pointer: coarse)');

  function setCompact(on) {
    shell.classList.toggle('compact', on);
    const label = mobile.matches ? 'Close workspace menu' : on ? 'Expand navigation labels' : 'Minimize navigation to icons';
    toggle.setAttribute('aria-label', label);
    toggle.title = label;
    if (mobile.matches) toggle.removeAttribute('aria-expanded');
    else toggle.setAttribute('aria-expanded', String(!on));
  }
  function setDrawer(on, restoreFocus = false) {
    shell.classList.toggle('drawer-open', on);
    open.setAttribute('aria-expanded', String(on));
    content.inert = on;
    side.inert = mobile.matches && !on;
    if (on) { side.setAttribute('role', 'dialog'); side.setAttribute('aria-modal', 'true'); toggle.focus(); }
    else { side.removeAttribute('role'); side.removeAttribute('aria-modal'); if (restoreFocus && mobile.matches) open.focus(); }
  }

  setCompact(true);
  setDrawer(false);
  open.onclick = () => setDrawer(true);
  document.querySelector('.nav-scrim').onclick = () => setDrawer(false, true);
  mobile.onchange = () => { setDrawer(false, side.contains(document.activeElement)); setCompact(shell.classList.contains('compact')); };
  toggle.onclick = () => (mobile.matches ? setDrawer(false, true) : setCompact(!shell.classList.contains('compact')));
  side.onkeydown = (e) => { if (e.key === 'Escape' && shell.classList.contains('drawer-open')) { e.preventDefault(); setDrawer(false, true); } };

  document.querySelectorAll('.sidebar .nav').forEach((link) => {
    link.addEventListener('click', () => {
      document.querySelectorAll('.sidebar .nav').forEach((n) => n.removeAttribute('aria-current'));
      link.setAttribute('aria-current', 'page');
      if (mobile.matches) setDrawer(false);
    });
  });
  $('logout').onclick = async () => {
    try { await fetch('/api/logout', { method: 'POST' }); } catch {}
    location.href = 'index.html';
  };
})();

initCharts();
renderMonitor();
renderReadings();
connectWebSocket();
