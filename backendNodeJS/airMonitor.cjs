'use strict';
/*
 * AirMonitor: anomaly detection + forecasting for the AirSense sensors.
 * No dependencies. Usage:
 *
 *   const { AirMonitor } = require('./airMonitor');
 *   const monitor = new AirMonitor();
 *   monitor.push({ temperature: 24.1, humidity: 51, mq6: 310, mq7: 150, mq135: 420 });
 *   monitor.getInstantPrediction();   // latest check + next predicted values (+/- band)
 *   monitor.getBatchPrediction();     // report of the last completed batch of readings
 */

const VARS = ['temperature', 'humidity', 'mq6', 'mq7', 'mq135'];

const DEFAULTS = {
  referenceSize: 17280, // readings kept as the frozen "normal" reference (a day at 5 s)
  batchSize: 5,       // readings per evaluation batch
  lags: 3,              // past readings the forecaster looks at
  horizon: 1,           // predict this many readings ahead (1 = the next reading)
  z: 3,                 // anomaly threshold, in standard deviations
  confirm: [3, 5],      // alert when 3 of the last 5 readings are anomalous
  ridge: 1e-3,          // tiny regularisation so the maths never blows up
  maxTrain: 20000,      // cap on stored training readings
  ranges: {             // physically possible values (anything else = corrupted)
    temperature: [-40, 80], humidity: [0, 100],
    mq6: [0, 4095], mq7: [0, 4095], mq135: [0, 4095],
  },
  maxJump: {            // largest believable change between two readings
    temperature: 5, humidity: 20, mq6: 1500, mq7: 1500, mq135: 1500,
  },
  fanThresholds: {      // placeholders: tune them to your sensors
    temperature: 30, humidity: 80, mq6: 2000, mq7: 2000, mq135: 2000,
  },
  onPrediction: null,   // (record) => {}  called for every evaluated reading
  onBatch: null,        // (report) => {}  called after every batch
  onAlert: null,        // (record) => {}  called when an alert starts
};

// ---------- small maths helpers ----------
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
const obj = (arr) => Object.fromEntries(VARS.map((v, j) => [v, arr[j]]));

function percentile(values, p) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.max(0, Math.ceil(p * s.length) - 1)];
}

// Solve A x = b (Gaussian elimination with partial pivoting)
function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = M[i][n];
    for (let k = i + 1; k < n; k++) s -= M[i][k] * x[k];
    x[i] = s / M[i][i];
  }
  return x;
}

class AirMonitor {
  constructor(opts = {}) {
    this.o = { ...DEFAULTS, ...opts };
    for (const k of ['ranges', 'maxJump', 'fanThresholds']) this.o[k] = { ...DEFAULTS[k], ...opts[k] };

    this.phase = 'learning';   // 'learning' (collecting the reference) -> 'running'
    this.idx = 0;              // number of accepted readings
    this.ref = [];             // frozen reference (normal data)
    this.train = [];           // reference + promoted clean batches
    this.batch = [];           // current test batch: { vec, rec }
    this.history = [];         // last `lags` readings, used as forecaster input
    this.pending = new Map();  // predictions waiting for their real value
    this.flags = [];           // recent anomaly flags (for the confirm rule)
    this.faults = Object.fromEntries([...VARS, 'jump'].map((v) => [v, 0]));
    this.lastGood = null;
    this.jumpStreak = 0;
    this.alerting = false;
    this.last = null;          // latest evaluated record
    this.next = null;          // latest forecast
    this.lastBatch = null;
    this.predictions = [];     // recent records (the "predictions table", capped)
  }

  // ---------- 1. the single input method ----------
  // reading = { temperature, humidity, mq6, mq7, mq135, time? }
  push(reading) {
    const vec = this._clean(reading);
    if (!vec) return { ok: false, faults: { ...this.faults } };

    this.idx++;
    this.history.push(vec);
    if (this.history.length > this.o.lags) this.history.shift();

    if (this.phase === 'learning') {
      this.ref.push(vec);
      if (this.ref.length >= this.o.referenceSize && this._learn()) {
        this.phase = 'running';
        this.train = this.ref.slice();
      }
      return { ok: true, phase: this.phase, collected: this.ref.length, needed: this.o.referenceSize };
    }

    const rec = this._evaluate(vec, reading.time ?? Date.now());
    this._collect(vec, rec);   // may retrain
    this._predictNext();
    rec.fan = this._fan(vec);

    this.last = rec;
    this.predictions.push(rec);
    if (this.predictions.length > 1000) this.predictions.shift();
    if (this.o.onPrediction) this.o.onPrediction(rec);
    if (rec.alert && !this.alerting && this.o.onAlert) this.o.onAlert(rec);
    this.alerting = rec.alert;
    return { ok: true, phase: this.phase, anomaly: rec.anomaly, alert: rec.alert, fan: rec.fan };
  }

  // ---------- 2. instant prediction ----------
  getInstantPrediction() {
    if (this.phase === 'learning') {
      return { phase: this.phase, collected: this.ref.length, needed: this.o.referenceSize };
    }
    return {
      phase: this.phase,
      faults: { ...this.faults },
      latest: this.last,
      next: this.next && {
        forReading: this.next.forReading,
        predicted: obj(this.next.predicted),
        band: obj(this.next.band),
      },
    };
  }

  // ---------- 3. report of the last completed batch ----------
  getBatchPrediction() {
    return this.lastBatch && { ...this.lastBatch };
  }

  // ---------- internals ----------
  _clean(r) {
    const vec = [];
    let bad = false, jump = false;
    VARS.forEach((v, j) => {
      const x = r[v];
      const [lo, hi] = this.o.ranges[v];
      if (typeof x !== 'number' || !Number.isFinite(x) || x < lo || x > hi) {
        this.faults[v]++;
        bad = true;
      } else if (this.lastGood && Math.abs(x - this.lastGood[j]) > this.o.maxJump[v]) {
        jump = true;
      }
      vec.push(x);
    });
    if (bad) return null;
    // a sudden jump is rejected, unless it persists for 3 readings (then it is real)
    if (jump && this.jumpStreak < 2) { this.jumpStreak++; this.faults.jump++; return null; }
    this.jumpStreak = 0;
    this.lastGood = vec;
    return vec;
  }

  // Learn mean/std from the reference, then fit the forecaster
  _learn() {
    const n = this.ref.length;
    this.mean = VARS.map((_, j) => this.ref.reduce((s, r) => s + r[j], 0) / n);
    this.std = VARS.map((v, j) => {
      const sd = Math.sqrt(this.ref.reduce((s, r) => s + (r[j] - this.mean[j]) ** 2, 0) / n);
      const [lo, hi] = this.o.ranges[v];
      return Math.max(sd, 0.01 * (hi - lo)); // floor, so a flat sensor doesn't cause false alarms
    });
    return this._fit(this.ref);
  }

  _features(window) {
    const f = [];
    for (const r of window) r.forEach((x, j) => f.push((x - this.mean[j]) / this.std[j]));
    f.push(1); // bias
    return f;
  }

  // Linear regression by hand: ridge-regularised normal equations, one model per variable
  _fit(data) {
    const { lags, horizon, ridge } = this.o;
    const rows = [], targets = [];
    for (let i = lags - 1; i + horizon < data.length; i++) {
      rows.push(this._features(data.slice(i - lags + 1, i + 1)));
      targets.push(data[i + horizon].map((x, j) => (x - this.mean[j]) / this.std[j]));
    }
    if (rows.length < 50) return false;

    const d = rows[0].length;
    const A = Array.from({ length: d }, () => new Array(d).fill(0));
    const B = VARS.map(() => new Array(d).fill(0));
    rows.forEach((x, n) => {
      for (let i = 0; i < d; i++) {
        for (let j = 0; j < d; j++) A[i][j] += x[i] * x[j];
        for (let v = 0; v < VARS.length; v++) B[v][i] += x[i] * targets[n][v];
      }
    });
    for (let i = 0; i < d; i++) A[i][i] += ridge;

    this.w = B.map((b) => solve(A, b));
    // typical error of the model per variable, in real units
    this.sigma = VARS.map((_, v) => {
      let s = 0;
      rows.forEach((x, n) => { s += (targets[n][v] - dot(this.w[v], x)) ** 2; });
      return Math.sqrt(s / rows.length) * this.std[v];
    });
    return true;
  }

  _predictNext() {
    if (this.history.length < this.o.lags) return;
    const x = this._features(this.history);
    const predicted = this.w.map((w, j) => dot(w, x) * this.std[j] + this.mean[j]);
    const band = this.sigma.map((s) => this.o.z * s);
    const forReading = this.idx + this.o.horizon;
    this.next = { forReading, predicted, band };
    this.pending.set(forReading, { predicted, band });
  }

  // Compare the real value with the earlier prediction + check against the reference
  _evaluate(vec, time) {
    const pred = this.pending.get(this.idx);
    this.pending.delete(this.idx);
    const error = pred ? vec.map((x, j) => x - pred.predicted[j]) : null;

    const hit = [];
    VARS.forEach((v, j) => {
      const outsideNormal = Math.abs(vec[j] - this.mean[j]) / this.std[j] > this.o.z;
      const missedForecast = error && Math.abs(error[j]) > pred.band[j];
      if (outsideNormal || missedForecast) hit.push(v);
    });

    const [need, of] = this.o.confirm;
    this.flags.push(hit.length > 0);
    if (this.flags.length > of) this.flags.shift();
    const alert = this.flags.filter(Boolean).length >= need;

    return {
      time,
      real: obj(vec),
      predicted: pred ? obj(pred.predicted) : null,
      error: error ? obj(error) : null,
      band: pred ? obj(pred.band) : null,
      anomalyVars: hit,
      anomaly: hit.length > 0,
      alert,
    };
  }

  // Gather a batch; when full: summarise errors, and retrain if the batch was clean
  _collect(vec, rec) {
    this.batch.push({ vec, rec });
    if (this.batch.length < this.o.batchSize) return;

    const mae = {}, p99 = {};
    VARS.forEach((v) => {
      const errs = this.batch.filter((b) => b.rec.error).map((b) => Math.abs(b.rec.error[v]));
      mae[v] = errs.length ? errs.reduce((s, e) => s + e, 0) / errs.length : null;
      p99[v] = percentile(errs, 0.99);
    });
    const alerts = this.batch.filter((b) => b.rec.alert).length;
    const anomalies = this.batch.filter((b) => b.rec.anomaly).length;
    const promoted = alerts === 0; // never learn from a batch that contained an alert

    if (promoted) {
      this.train.push(...this.batch.map((b) => b.vec));
      if (this.train.length > this.o.maxTrain) this.train.splice(0, this.train.length - this.o.maxTrain);
      this._fit(this.train);
    }
    this.lastBatch = { size: this.batch.length, mae, p99, anomalies, alerts, promoted, endedAt: rec.time };
    this.batch = [];
    if (this.o.onBatch) this.o.onBatch(this.lastBatch);
  }

  // Fan rule: live threshold always wins; the forecast only starts the fan early
  // when the predicted value exceeds the threshold by more than its error band.
  _fan(vec) {
    const reasons = [];
    VARS.forEach((v, j) => {
      const th = this.o.fanThresholds[v];
      if (vec[j] > th) reasons.push(`${v} above threshold`);
      else if (this.next && this.next.predicted[j] - this.next.band[j] > th) {
        reasons.push(`${v} predicted above threshold`);
      }
    });
    return { on: reasons.length > 0, reasons };
  }
}

module.exports = { AirMonitor, VARS };
