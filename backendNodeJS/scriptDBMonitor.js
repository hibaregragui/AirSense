// scriptDBMonitor.js  (ES module)
// MQTT -> AirMonitor -> MySQL -> dashboard (WSS), plus the login (see webserver.js)
// Setup:
//   1. airMonitor.cjs, auth.js, db.js, webserver.js and the "public" folder sit next to this file
//   2. npm install mqtt ws mysql2
//   3. node create-user.js <username> <password> admin     (once, creates the first user)
//   4. node scriptDBMonitor.js, then open https://localhost:8080

import mqtt from "mqtt";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { WebSocketServer, WebSocket } from "ws";
import { pool } from "./db.js";                       // MySQL pool (XAMPP)
import { createWebServer } from "./webserver.js";    // dashboard files + login
import { AirMonitor } from "./airMonitor.cjs";          // NEW

const CA_PATH   = "C:\\Users\\ORIGINAL\\Desktop\\IoT_TLS\\ca.crt";
const CERT_PATH = "C:\\Users\\ORIGINAL\\Desktop\\IoT_TLS\\websocket_certs\\websocket.crt";
const KEY_PATH  = "C:\\Users\\ORIGINAL\\Desktop\\IoT_TLS\\websocket_certs\\websocket.key";

const WSS_PORT  = 8080;
const TOPICS    = ["data", "capteur/donnees"];
// 17280 = 24 h at one reading / 5 s. Use a small number (e.g. 200) to test.
const REFERENCE_SIZE = Number(process.env.REFERENCE_SIZE) || 50;

// ====== MYSQL ======
// the connection pool now lives in db.js (shared with create-user.js)

// Fixed safety thresholds (real-world limits). Still the main alarm.
const SEUILS = {
  co2:         { nom: "CO2",         unite: "ppm", warn: 1000, alarm: 1500 },
  co:          { nom: "CO",          unite: "ppm", warn: 50,   alarm: 100 },
  qualite_air: { nom: "Gaz (MQ6)",   unite: "",    warn: 400,  alarm: 800 },
  temperature: { nom: "Température", unite: "°C",  warn: 30,   alarm: 35 },
  humidite:    { nom: "Humidité",    unite: "%",   warn: 70,   alarm: 85 },
};

function evaluer(m) {
  let niveau = "GOOD";
  const depassements = [];
  for (const [cle, s] of Object.entries(SEUILS)) {
    const v = m[cle];
    if (v === null || v === undefined) continue;
    if (v >= s.alarm) {
      niveau = "ALARM";
      depassements.push(`${s.nom}=${Math.round(v * 10) / 10}${s.unite} (alarme ${s.alarm})`);
    } else if (v >= s.warn) {
      if (niveau === "GOOD") niveau = "WARN";
      depassements.push(`${s.nom}=${Math.round(v * 10) / 10}${s.unite} (avert. ${s.warn})`);
    }
  }
  return { niveau, depassements };
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
let dernierNiveau = "GOOD";
let dernierVent = null;

function lireVentilateur(v) {
  if (v === true || v === 1 || v === "1" || String(v).toUpperCase() === "ON") return "ON";
  if (v === false || v === 0 || v === "0" || String(v).toUpperCase() === "OFF") return "OFF";
  return null;
}

// 3 INSERTs: mesures, alertes (on state change), ventilateur_etats (on change)
async function enregistrer(message) {
  let j;
  try { j = JSON.parse(message.toString()); } catch { return; }
  if (!j || typeof j !== "object") return;

  const m = {
    temperature: num(j.temperature), humidite: num(j.humidite),
    co2: num(j.CO2), co: num(j.CO), qualite_air: num(j.qualiteAir),
  };
  const { niveau, depassements } = evaluer(m);
  try {
    const [r] = await pool.execute(
      "INSERT INTO mesures (temperature, humidite, co2, co, qualite_air, niveau) VALUES (?,?,?,?,?,?)",
      [m.temperature, m.humidite, m.co2, m.co, m.qualite_air, niveau]);

    if (niveau !== "GOOD" && niveau !== dernierNiveau) {
      await pool.execute("INSERT INTO alertes (mesure_id, niveau, message) VALUES (?,?,?)",
        [r.insertId, niveau, depassements.join(" ; ").slice(0, 250)]);
      console.log(`ALERTE ${niveau} : ${depassements.join(" ; ")}`);
    }
    dernierNiveau = niveau;

    const vent = lireVentilateur(j.ventilateur);
    if (vent && vent !== dernierVent) {
      await pool.execute("INSERT INTO ventilateur_etats (mesure_id, etat) VALUES (?, ?)", [r.insertId, vent]);
      console.log("VENTILATEUR :", vent);
      dernierVent = vent;
    }
  } catch (e) {
    console.error("MySQL :", e.message);
  }
}

let file = Promise.resolve();

// ====== HTTPS SERVER: dashboard + login + WSS ======
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { server, getSession } = createWebServer({
  pool,
  tls: { cert: fs.readFileSync(CERT_PATH), key: fs.readFileSync(KEY_PATH) },
  publicDir: path.join(__dirname, "public"),
});

// the live data is only sent to browsers that are logged in (same session cookie)
const wss = new WebSocketServer({ server, verifyClient: ({ req }) => !!getSession(req) });
server.listen(WSS_PORT, () => console.log(`Dashboard + WSS: https://localhost:${WSS_PORT}`));

wss.on("connection", (ws) => {
  console.log("the browser is connected");
  // NEW: a dashboard that connects mid-way gets the current monitor state at once
  ws.send(JSON.stringify({ type: "state", data: monitor.getInstantPrediction() }));
  ws.on("close", () => console.log("the browser is disconnected"));
  ws.on("error", (err) => console.error("browser socket error:", err.message));
});
wss.on("error", (err) => console.error("WebSocket server error:", err.message));
server.on("tlsClientError", (err) => console.error("TLS error:", err.message));

function broadcast(obj) {
  const text = JSON.stringify(obj);
  wss.clients.forEach((ws) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(text);
  });
}
// NEW: same thing, but for the monitor's message types -> { type, data }
const send = (type, data) => broadcast({ type, data });

// ====== MQTT ======
const client = mqtt.connect("mqtts://192.168.1.9:8883", {
  username: "amin",
  password: "12345",
  ca: fs.readFileSync(CA_PATH),
});

client.on("connect", async () => {
  console.log("the broker is connected");
  await restoreFromDatabase();     // old readings first, then live ones
  client.subscribe(TOPICS, () => console.log("subscribed to:", TOPICS.join(", ")));
});
client.on("error", (err) => console.error("MQTT error:", err.message));

// ====== NEW: AIR MONITOR ======
let replaying = false;   // true while old readings are fed in at startup: nothing is sent out

const monitor = new AirMonitor({
  referenceSize: REFERENCE_SIZE,

  // Your values are in ppm, not raw 0-4095 ADC counts, so widen the "possible" range
  // (anything outside it is treated as a corrupted reading and thrown away).
  ranges: { mq6: [0, 10000], mq7: [0, 10000], mq135: [0, 10000] },


  // called for EVERY evaluated reading (only after the learning phase)
  onPrediction: (rec) => {
    if (replaying) return;
    // attach the forecast for the NEXT reading (the dashboard shows it as "Next: x ± band")
    const { fan, ...rest } = rec;   // the fan advice is not used any more
    send("prediction", { ...rest, next: monitor.getInstantPrediction().next });
  },
  onBatch: (report) => {
    if (replaying) return;
    console.log("Batch done:", JSON.stringify(report));
    send("batch", report);
  },
  onAlert: (rec) => {
    if (replaying) return;
    console.log("ANOMALY ALERT:", rec.anomalyVars.join(", "));
    send("alert", rec);
  },
});

// Your ESP32 field names -> the monitor's names.
// ASSUMPTION: qualiteAir = MQ6, CO = MQ7, CO2 = MQ135. Change it if your wiring differs.
function toMonitorReading(j) {
  return {
    temperature: j.temperature,
    humidity:    j.humidite,
    mq6:         j.qualiteAir,
    mq7:         j.CO,
    mq135:       j.CO2,
  };
}

// Rebuild the monitor from the readings already stored in MySQL, so a restart
// does not send learning back to zero. Runs once, before we subscribe to MQTT.
// ASSUMPTION: the table `mesures` has an auto-increment column called `id`.
let restored = false;
async function restoreFromDatabase() {
  if (restored) return;
  restored = true;
  const n = (v) => (v === null || v === undefined ? null : Number(v));   // DECIMAL columns come back as strings
  try {
    const [rows] = await pool.query(
      "SELECT temperature, humidite, co2, co, qualite_air FROM mesures ORDER BY id DESC LIMIT ?",
      [REFERENCE_SIZE]);
    replaying = true;
    for (const r of rows.reverse()) {                                    // oldest first
      monitor.push({ temperature: n(r.temperature), humidity: n(r.humidite),
                     mq6: n(r.qualite_air), mq7: n(r.co), mq135: n(r.co2) });
    }
    const st = monitor.getInstantPrediction();
    console.log(`Monitor restored from MySQL: ${rows.length} readings, phase = ${st.phase}`);
  } catch (e) {
    console.error("Restore failed, the monitor starts empty:", e.message);
  } finally {
    replaying = false;
  }
}

client.on("message", (topic, message) => {
  let data;
  try { data = JSON.parse(message.toString()); }
  catch { console.log("json is not correct"); return; }

  const m = {
    temperature: num(data.temperature), humidite: num(data.humidite),
    co2: num(data.CO2), co: num(data.CO), qualite_air: num(data.qualiteAir),
  };
  const { niveau } = evaluer(m);   // same levels as the database (GOOD / WARN / ALARM)

  console.log(`${topic}: T=${data.temperature}°C H=${data.humidite}% CO2=${data.CO2}ppm CO=${data.CO}ppm Q=${data.qualiteAir}`);

  // 1) the original live reading: the existing dashboard keeps working unchanged
  broadcast({ type: "reading", ...m, niveau, cree_le: new Date().toISOString() });

  // 2) NEW: feed the monitor, tell the dashboard what happened
  const res = monitor.push(toMonitorReading(data));
  if (!res.ok) {
    send("fault", res.faults);                                  // rejected reading (counted)
  } else if (res.phase === "learning") {
    send("learning", { collected: res.collected, needed: res.needed });
  }

  // 3) MySQL, as before
  file = file.then(() => enregistrer(message)).catch(console.error);
});