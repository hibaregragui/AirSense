// HTTPS server: serves the dashboard files and handles the login against MySQL.
//   POST /api/login   { username, password }  -> sets a session cookie
//   POST /api/logout                          -> clears it
//   GET  /api/me                              -> { name, role } or 401
// Every page except index.html (the login page) needs a valid session.
// The WebSocket (live data) checks the same cookie, see getSession().
import https from "https";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { hashPassword, verifyPassword } from "./auth.js";

const COOKIE = "airsense_sid";
const SESSION_MS = 12 * 60 * 60 * 1000;          // a login lasts 12 hours
const MAX_FAILS = 5, BLOCK_MS = 60 * 1000;       // 5 wrong passwords -> blocked for 1 minute

const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

// Used when the username does not exist, so the answer takes the same time either way
const DUMMY_HASH = await hashPassword("not-a-real-password");

function parseCookies(header = "") {
  const out = {};
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

function readBody(req, limit = 4096) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) { reject(new Error("body too large")); req.destroy(); }
      else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

export function createWebServer({ pool, tls, publicDir }) {
  const root = path.resolve(publicDir);
  const sessions = new Map();     // token -> { id, name, role, expires }   (in memory)
  const failures = new Map();     // ip -> { count, until }

  setInterval(() => {
    const now = Date.now();
    for (const [t, s] of sessions) if (s.expires < now) sessions.delete(t);
  }, 60 * 60 * 1000).unref();

  function getSession(req) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    const s = token && sessions.get(token);
    if (!s) return null;
    if (s.expires < Date.now()) { sessions.delete(token); return null; }
    return s;
  }

  function sendJson(res, status, obj, headers = {}) {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
    res.end(JSON.stringify(obj));
  }

  const cookie = (value, maxAgeS) =>
    `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAgeS}`;

  async function logConnexion(userId, ip, statut) {
    try {
      await pool.execute("INSERT INTO connexions (utilisateur_id, adresse_ip, statut) VALUES (?,?,?)",
        [userId, String(ip || "").slice(0, 45), statut]);
    } catch (e) {
      console.error("MySQL (connexions):", e.message);   // a logging problem never blocks the login
    }
  }

  async function handleLogin(req, res) {
    const ip = req.socket.remoteAddress;
    const f = failures.get(ip);
    if (f && f.until > Date.now()) {
      return sendJson(res, 429, { error: "Trop de tentatives. Réessayez dans une minute." });
    }

    let body;
    try { body = JSON.parse(await readBody(req)); }
    catch { return sendJson(res, 400, { error: "Requête invalide." }); }
    const username = String(body.username || "").trim().slice(0, 100);
    const password = String(body.password || "").slice(0, 200);

    let user = null;
    try {
      const [rows] = await pool.execute(
        "SELECT id, nom_utilisateur, mot_de_passe FROM utilisateurs WHERE nom_utilisateur = ? LIMIT 1",
        [username]);
      user = rows[0] || null;
    } catch (e) {
      console.error("MySQL (login):", e.message);
      return sendJson(res, 500, { error: "Erreur du serveur (base de données)." });
    }

    const ok = await verifyPassword(password, user ? user.mot_de_passe : DUMMY_HASH);
    // every attempt on an existing user goes in the `connexions` table (unknown names cannot: foreign key)
    if (user) await logConnexion(user.id, ip, ok ? "succes" : "echec");
    if (!user || !ok) {
      const n = (f ? f.count : 0) + 1;       // (count is reset to 0 when a block starts)
      failures.set(ip, n >= MAX_FAILS ? { count: 0, until: Date.now() + BLOCK_MS } : { count: n, until: 0 });
      console.log(`LOGIN refused for "${username}" from ${ip}`);
      return sendJson(res, 401, { error: "Nom d'utilisateur ou mot de passe incorrect." });
    }

    failures.delete(ip);
    const token = crypto.randomBytes(32).toString("hex");
    const name = user.nom_utilisateur;
    sessions.set(token, { id: user.id, name, role: "user", expires: Date.now() + SESSION_MS });
    console.log(`LOGIN ok: ${name}`);
    sendJson(res, 200, { name, role: "user" }, { "Set-Cookie": cookie(token, SESSION_MS / 1000) });
  }

  function serveStatic(req, res, pathname) {
    let rel;
    try { rel = decodeURIComponent(pathname); } catch { res.writeHead(400); return res.end(); }
    if (rel.includes("\0")) { res.writeHead(400); return res.end(); }
    if (rel === "/") rel = "/index.html";

    const file = path.resolve(root, "." + rel);
    if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }

    // only known file types are served (this also blocks tricks like "dashboard.html." on Windows)
    const ext = path.extname(file).toLowerCase();
    const type = TYPES[ext];
    if (!type) { res.writeHead(404); return res.end("Not found"); }

    // every page except the login page needs a session
    if (ext === ".html" && path.basename(file).toLowerCase() !== "index.html" && !getSession(req)) {
      res.writeHead(302, { Location: "/index.html" });
      return res.end();
    }

    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("Not found"); }
      res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff" });
      res.end(req.method === "HEAD" ? undefined : data);
    });
  }

  const server = https.createServer(tls, async (req, res) => {
    try {
      const { pathname } = new URL(req.url, "https://localhost");

      if (pathname === "/api/login" && req.method === "POST") return await handleLogin(req, res);

      if (pathname === "/api/logout" && req.method === "POST") {
        const token = parseCookies(req.headers.cookie)[COOKIE];
        if (token) sessions.delete(token);
        return sendJson(res, 200, { ok: true }, { "Set-Cookie": cookie("", 0) });
      }

      if (pathname === "/api/me" && req.method === "GET") {
        const s = getSession(req);
        return s ? sendJson(res, 200, { name: s.name, role: s.role })
                 : sendJson(res, 401, { error: "Non connecté." });
      }

      if (req.method === "GET" || req.method === "HEAD") return serveStatic(req, res, pathname);
      res.writeHead(405); res.end();
    } catch (e) {
      console.error("HTTP error:", e.message);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });

  return { server, getSession };
}
