// ============================================================
// TEKA-TEKI SILANG NUSANTARA — server (zero-dependency Node)
// - API puzzle TANPA jawaban (jawaban hanya di server)
// - POST /api/check: periksa jawaban, tidak pernah bocorkan kunci
// - POST /api/save + GET /api/save/:id: simpan progres via ID unik
// - Cache: puzzle DB di-memory + Cache-Control utk aset statis
// ============================================================
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { getPuzzle, buildPublicPuzzle, checkPuzzle, loadPuzzles } = require("./generator.js");

const ROOT = path.join(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, "data");
const PORT = parseInt(process.env.PORT || "3000", 10);

// ---------- Loader .env (zero-dependency) ----------
function loadEnv() {
  const file = path.join(ROOT, ".env");
  let raw = "";
  try { raw = fs.readFileSync(file, "utf8"); } catch (e) { return; }
  for (const line of raw.split("\n")) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    if (process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
loadEnv();
const ASSET_VERSION = process.env.ASSET_VERSION || "1";
const GA_MEASUREMENT_ID = process.env.GA_MEASUREMENT_ID || "";

// CSP hash untuk inline script Google tag (tanpa 'unsafe-inline').
// Hash dihitung dari konten persis yang disajikan (placeholder sudah disubstitusi).
let GA_CSP_HASH = "";
if (GA_MEASUREMENT_ID) {
  try {
    const htmlFile = fs.readFileSync(path.join(PUBLIC_DIR, "index.html"), "utf8");
    const m = htmlFile.match(/<script>\s*window\.dataLayer[\s\S]*?<\/script>/);
    if (m) {
      const body = m[0]
        .replace(/^<script>/, "")
        .replace(/<\/script>$/, "")
        .replace(/{{GA_MEASUREMENT_ID}}/g, GA_MEASUREMENT_ID);
      GA_CSP_HASH = " 'sha256-" + crypto.createHash("sha256").update(body).digest("base64") + "'";
    }
  } catch (e) { /* abaikan */ }
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
};

// ---------- DB puzzle ----------
let PUZZLES = [];
try {
  PUZZLES = loadPuzzles();
  console.log(`[db] ${PUZZLES.length} puzzle dimuat dari data/puzzles.json`);
} catch (e) {
  console.error("[db] puzzles.json tidak ditemukan! Jalankan: node scripts/make_puzzles.js");
  console.error(e.message);
}

// ---------- Penyimpanan progres (save via ID unik) ----------
const SAVES_FILE = path.join(DATA_DIR, "saves.json");
let SAVES = {};
try {
  SAVES = JSON.parse(fs.readFileSync(SAVES_FILE, "utf8"));
} catch (e) {
  SAVES = {};
}
let saveWriteQueue = Promise.resolve();
function persistSaves() {
  const tmp = SAVES_FILE + ".tmp";
  saveWriteQueue = saveWriteQueue.then(() =>
    fs.promises.writeFile(tmp, JSON.stringify(SAVES)).then(() => fs.promises.rename(tmp, SAVES_FILE))
  );
  return saveWriteQueue;
}

// ---------- Rate limit sederhana ----------
const rateMap = new Map();
function rateLimit(ip) {
  const now = Date.now();
  const rec = rateMap.get(ip);
  if (!rec || now > rec.resetAt) {
    rateMap.set(ip, { count: 1, resetAt: now + 60000 });
    return true;
  }
  rec.count++;
  return rec.count <= 240; // 240 req/menit/IP utk API
}

// ---------- Cap save per IP (anti-abuse) ----------
const saveCount = new Map();
function saveLimit(ip) {
  const now = Date.now();
  const rec = saveCount.get(ip);
  if (!rec || now > rec.resetAt) {
    saveCount.set(ip, { count: 1, resetAt: now + 3600000 });
    return true;
  }
  rec.count++;
  return rec.count <= 30; // max 30 save/jam/IP
}

// ---------- Util ----------
function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}
function validDateStr(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + "T00:00:00Z"));
}
function todayStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function readBody(req, limit = 512 * 1024) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        resolve(null);
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        resolve(null);
      }
    });
    req.on("error", () => resolve(null));
  });
}

// ---------- Routing ----------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const p = url.pathname;
  const ip = req.socket.remoteAddress || "?";

  // ===== Security headers untuk SEMUA response =====
  const securityHeaders = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "Cross-Origin-Opener-Policy": "same-origin",
  };
  for (const [k, v] of Object.entries(securityHeaders)) res.setHeader(k, v);
  if (req.socket.encrypted) res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");

  // Method check: hanya GET/POST yang diizinkan
  if (!["GET", "POST", "HEAD"].includes(req.method)) {
    res.writeHead(405, { Allow: "GET, POST, HEAD" });
    return res.end("method tidak diizinkan");
  }

  // ===== API =====
  if (p.startsWith("/api/")) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (p === "/api/today") {
      return json(res, 200, { date: todayStr(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "local" });
    }
    if (p === "/api/info") {
      return json(res, 200, {
        total: PUZZLES.length,
        size: 11,
        epoch: "2026-08-01",
        cycle: PUZZLES.length,
        onDemand: false,
      });
    }

    if (p === "/api/puzzle") {
      const date = url.searchParams.get("date") || todayStr();
      if (!validDateStr(date)) return json(res, 400, { error: "format tanggal tidak valid" });
      const puz = getPuzzle(date);
      if (!puz) return json(res, 404, { error: "puzzle gagal dibuat untuk tanggal ini" });
      return json(res, 200, buildPublicPuzzle(puz)); // TANPA jawaban
    }

    if (p === "/api/check") {
      if (!rateLimit(ip)) return json(res, 429, { error: "terlalu banyak permintaan" });
      const body = await readBody(req);
      if (!body) return json(res, 400, { error: "body tidak valid" });
      const { id, letters } = body;
      if (!validDateStr(id)) return json(res, 400, { error: "id puzzle tidak valid" });
      const puz = getPuzzle(id);
      if (!puz) return json(res, 404, { error: "puzzle tidak ditemukan" });
      const result = checkPuzzle(puz, letters);
      if (result.error) return json(res, 400, result);
      return json(res, 200, result);
    }

    if (p === "/api/save") {
      if (!rateLimit(ip)) return json(res, 429, { error: "terlalu banyak permintaan" });
      if (!saveLimit(ip)) return json(res, 429, { error: "batas simpan harian tercapai (30/jam)" });
      const body = await readBody(req);
      if (!body) return json(res, 400, { error: "body tidak valid" });
      const { id, letters } = body;
      if (!validDateStr(id)) return json(res, 400, { error: "id puzzle tidak valid" });
      const puz = getPuzzle(id);
      if (!puz) return json(res, 404, { error: "puzzle tidak ditemukan" });
      const size = puz.size || puz.grid.length || 11;
      if (!Array.isArray(letters) || letters.length !== size) {
        return json(res, 400, { error: "format huruf tidak valid" });
      }
      const saveId = crypto.randomBytes(6).toString("base64url");
      SAVES[saveId] = {
        id: saveId,
        puzzle_id: id,
        letters,
        updatedAt: new Date().toISOString(),
      };
      persistSaves().catch((e) => console.error("[save] persist gagal:", e.message));
      return json(res, 200, { save_id: saveId });
    }

    const saveMatch = p.match(/^\/api\/save\/([A-Za-z0-9_-]{6,32})$/);
    if (saveMatch) {
      const rec = SAVES[saveMatch[1]];
      if (!rec) return json(res, 404, { error: "save tidak ditemukan" });
      return json(res, 200, { puzzle_id: rec.puzzle_id, letters: rec.letters, updatedAt: rec.updatedAt });
    }

    return json(res, 404, { error: "endpoint tidak dikenal" });
  }

  // ===== Statis =====
  let filePath;
  if (p === "/") filePath = path.join(PUBLIC_DIR, "index.html");
  else filePath = path.join(PUBLIC_DIR, path.normalize(p).replace(/^(\.\.[\/\\])+/, ""));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end("forbidden");
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      return res.end("404 — tidak ditemukan");
    }
    const ext = path.extname(filePath).toLowerCase();
    const cache = ext === ".html" ? "no-cache" : "public, max-age=3600";
    const headers = {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Cache-Control": cache,
      "X-Content-Type-Options": "nosniff",
    };
    // CSP untuk HTML
    if (ext === ".html") {
      headers["Content-Security-Policy"] =
        "default-src 'self'; " +
        "script-src 'self' https://www.googletagmanager.com" + GA_CSP_HASH + "; " +
        "style-src 'self' https://fonts.googleapis.com; " +
        "font-src 'self' https://fonts.gstatic.com; " +
        "img-src 'self' data: https://www.google-analytics.com; " +
        "connect-src 'self' https://www.google-analytics.com https://analytics.google.com https://region1.google-analytics.com; " +
        "base-uri 'none'; " +
        "form-action 'none'; " +
        "frame-ancestors 'none'";
    }
    res.writeHead(200, headers);
    if (ext === ".html" || ext === ".js") {
      let body = data
        .toString("utf8")
        .replace(/{{ASSET_VERSION}}/g, ASSET_VERSION)
        .replace(/{{GA_MEASUREMENT_ID}}/g, GA_MEASUREMENT_ID);
      // Tanpa ID GA → buang blok Google tag agar tidak ada request eksternal
      if (!GA_MEASUREMENT_ID && ext === ".html") {
        body = body.replace(
          /\s*<!-- Google tag \(gtag\.js\) -->[\s\S]*?<\/script>\s*<script>[\s\S]*?<\/script>/,
          ""
        );
      }
      res.end(body);
    } else {
      res.end(data);
    }
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[tekateki] berjalan di http://0.0.0.0:${PORT}`);
  console.log(`[tekateki] zona waktu: ${process.env.TZ || "system"}`);
});
