/* ============================================================
   TEKA-TEKI SILANG NUSANTARA — frontend logic
   Jawaban TIDAK pernah ada di client; semua dicek di server.
   ============================================================ */
"use strict";

const $ = (id) => document.getElementById(id);
const API = {
  async puzzle(date) {
    const r = await fetch(`/api/puzzle?date=${date}`);
    if (!r.ok) throw new Error((await r.json()).error || "gagal ambil puzzle");
    return r.json();
  },
  async check(id, letters) {
    const r = await fetch("/api/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, letters }),
    });
    if (!r.ok) throw new Error((await r.json()).error || "gagal periksa");
    return r.json();
  },
  async save(id, letters) {
    const r = await fetch("/api/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, letters }),
    });
    if (!r.ok) throw new Error((await r.json()).error || "gagal simpan");
    return r.json();
  },
  async load(saveId) {
    const r = await fetch(`/api/save/${saveId}`);
    if (!r.ok) throw new Error((await r.json()).error || "save tidak ditemukan");
    return r.json();
  },
};

const state = {
  puz: null,          // puzzle publik (tanpa jawaban)
  letters: [],        // 2D array char
  cur: null,          // {r, c}
  dir: "A",           // 'A' across | 'D' down
  correctWords: new Set(), // id kata yang sudah benar
  solved: false,
};

const KEY_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/* ---------- utilitas ---------- */
function cellKey(r, c) { return r + "," + c; }
// Nomor sel: tangani dua format numbers dari server.
//  - 2D array int  : [[0,1,0,...], ...] (format baru)
//  - baris string   : ["1 2        ", " 10         "] (format lama, ruang-padded)
// Tokenisasi via matchAll agar angka 2 digit (mis. 10) tetap utuh di satu sel.
function cellNumber(numbers, r, c) {
  if (!numbers) return 0;
  const row = numbers[r];
  if (row === undefined || row === null) return 0;
  if (Array.isArray(row)) return Number(row[c]) || 0;
  if (typeof row === "string") {
    let n = 0;
    for (const m of row.matchAll(/\d+/g)) {
      if (m.index === c) { n = parseInt(m[0], 10); break; }
    }
    return n;
  }
  return Number(row) || 0;
}
function fmtDate(d) {
  return d.toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function parseDate(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
function addDays(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function showBanner(msg) {
  const b = $("statusBanner");
  b.textContent = msg;
  b.classList.remove("hidden");
}
function hideBanner() { $("statusBanner").classList.add("hidden"); }
// Event analytics (no-op jika analytics.js tidak aktif / ID kosong)
function track(name, params) {
  if (typeof window.trackEvent === "function") window.trackEvent(name, params);
}

/* ---------- lookup kata ---------- */
function wordsAt(r, c) {
  if (!state.puz) return [];
  return state.puz.words.filter((w) => {
    if (w.dir === "A") return w.r === r && c >= w.c && c < w.c + w.len;
    return w.c === c && r >= w.r && r < w.r + w.len;
  });
}
function currentWord() {
  if (!state.cur) return null;
  const ws = wordsAt(state.cur.r, state.cur.c);
  return ws.find((w) => w.dir === state.dir) || ws[0] || null;
}
function wordCells(w) {
  const cells = [];
  for (let i = 0; i < w.len; i++) {
    cells.push(w.dir === "A" ? [w.r, w.c + i] : [w.r + i, w.c]);
  }
  return cells;
}

/* ---------- render board ---------- */
function renderBoard() {
  const board = $("board");
  board.innerHTML = "";
  board.style.gridTemplateColumns = `repeat(${state.puz.size}, 1fr)`;
  for (let r = 0; r < state.puz.size; r++) {
    for (let c = 0; c < state.puz.size; c++) {
      const isBlack = state.puz.grid[r][c] === "#";
      const cell = document.createElement("div");
      cell.className = "cell" + (isBlack ? " black" : "");
      cell.dataset.r = r;
      cell.dataset.c = c;
      if (!isBlack) {
        const n = cellNumber(state.puz.numbers, r, c);
        if (n > 0) {
          const span = document.createElement("span");
          span.className = "cnum";
          span.textContent = n;
          cell.appendChild(span);
        }
        const letter = document.createElement("span");
        letter.className = "cletter";
        cell.appendChild(letter);
        cell.tabIndex = 0;
        cell.addEventListener("click", () => selectCell(r, c));
        cell.addEventListener("keydown", (e) => {
          if (e.key === "Enter") { e.preventDefault(); selectCell(r, c); }
        });
      }
      board.appendChild(cell);
    }
  }
}

function paintCell(r, c) {
  const idx = r * state.puz.size + c;
  const cell = $("board").children[idx];
  if (!cell || state.puz.grid[r][c] === "#") return;
  const letter = state.letters[r][c] || "";
  const letterEl = cell.querySelector(".cletter");
  if (letterEl) letterEl.textContent = letter;
}

function refreshCellClasses() {
  const board = $("board");
  if (!state.puz) return;
  const w = currentWord();
  const inWord = w ? new Set(wordCells(w).map(([r, c]) => cellKey(r, c))) : new Set();
  for (let r = 0; r < state.puz.size; r++) {
    for (let c = 0; c < state.puz.size; c++) {
      if (state.puz.grid[r][c] === "#") continue;
      const cell = board.children[r * state.puz.size + c];
      cell.classList.remove("inword", "current", "correct", "wrong", "solvedword");
      const k = cellKey(r, c);
      if (state.cur && state.cur.r === r && state.cur.c === c) {
        cell.classList.add("current");
      } else if (inWord.has(k)) {
        cell.classList.add("inword");
      }
      // tanda benar/salah dari hasil periksa
      const ws = wordsAt(r, c);
      const anyCorrect = ws.some((x) => state.correctWords.has(x.id));
      const anyWrong = ws.some((x) => state.wrongWords && state.wrongWords.has(x.id) && !state.correctWords.has(x.id));
      if (anyCorrect && !cell.classList.contains("current")) cell.classList.add("correct");
      if (anyCorrect) cell.classList.add("solvedword");
      if (anyWrong && !anyCorrect) cell.classList.add("wrong");
    }
  }
  // auto-switch clue tab ke arah aktif (mobile only; desktop shows both)
  if (w) showClueTab(w.dir);
  // sorot klue aktif
  document.querySelectorAll(".clueitem").forEach((el) => {
    el.classList.toggle("active", !!w && el.dataset.wid === w.id);
  });
  // gulir klue aktif ke tampilan
  const active = document.querySelector(".clueitem.active");
  if (active && active.scrollIntoView) {
    active.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
}

/* ---------- seleksi ---------- */
function showKeyboard() {
  const kb = $("keyboard");
  kb.classList.remove("hidden");
  document.body.classList.add("keyboard-open");
}
function hideKeyboard() {
  const kb = $("keyboard");
  kb.classList.add("hidden");
  document.body.classList.remove("keyboard-open");
}
function selectCell(r, c) {
  if (state.puz.grid[r][c] === "#") return;
  if (state.cur && state.cur.r === r && state.cur.c === c) {
    state.dir = state.dir === "A" ? "D" : "A"; // tap dua kali = ganti arah
  } else {
    // pilih arah sesuai kata yang tersedia
    const ws = wordsAt(r, c);
    if (ws.some((w) => w.dir === state.dir)) { /* pertahankan arah */ }
    else state.dir = ws[0] ? ws[0].dir : "A";
  }
  state.cur = { r, c };
  updateDirLabel();
  refreshCellClasses();
  paintCell(r, c);
  if (!isDesktop()) showKeyboard();
}

function moveTo(r, c) {
  const size = state.puz.size;
  if (r < 0 || r >= size || c < 0 || c >= size) return;
  if (state.puz.grid[r][c] === "#") return;
  state.cur = { r, c };
  refreshCellClasses();
}
function stepFrom(r, c, dir, delta) {
  const size = state.puz.size;
  for (let i = 1; i < size; i++) {
    const nr = dir === "A" ? r : r + delta * i;
    const nc = dir === "A" ? c + delta * i : c;
    if (nr < 0 || nr >= size || nc < 0 || nc >= size) return null;
    if (state.puz.grid[nr][nc] === ".") return { r: nr, c: nc };
  }
  return null;
}

/* ---------- input huruf ---------- */
function typeLetter(ch) {
  if (!state.cur || state.solved) return;
  const { r, c } = state.cur;
  state.letters[r][c] = ch;
  onEdit(r, c);
  paintCell(r, c);
  const next = stepFrom(r, c, state.dir, 1);
  if (next) { state.cur = next; }
  refreshCellClasses();
  autoSaveLocal();
}
function backspace() {
  if (!state.cur) return;
  const { r, c } = state.cur;
  if (state.letters[r][c]) {
    state.letters[r][c] = "";
    onEdit(r, c);
    paintCell(r, c);
  } else {
    const prev = stepFrom(r, c, state.dir, -1);
    if (prev) {
      state.cur = prev;
      state.letters[prev.r][prev.c] = "";
      onEdit(prev.r, prev.c);
      paintCell(prev.r, prev.c);
    }
  }
  refreshCellClasses();
  autoSaveLocal();
}
function onEdit(r, c) {
  // jika ada kata yang sudah dinyatakan benar & selnya diubah → batalkan status benar
  const ws = wordsAt(r, c);
  let changed = false;
  for (const w of ws) {
    if (state.correctWords.has(w.id)) {
      state.correctWords.delete(w.id);
      changed = true;
    }
  }
  if (changed) {
    state.wrongWords = new Set();
    updateProgress();
  }
}

/* ---------- keyboard on-screen ---------- */
function buildKeyboard() {
  const rows = $("keyRows");
  const row1 = "QWERTYUIOP".split("");
  const row2 = "ASDFGHJKL".split("");
  const row3 = "ZXCVBNM".split("");
  [row1, row2, row3].forEach((row, ri) => {
    const rowDiv = document.createElement("div");
    rowDiv.className = "keyrow";
    for (const ch of row) {
      const b = document.createElement("button");
      b.className = "key";
      b.textContent = ch;
      b.dataset.k = ch;
      b.setAttribute("aria-label", "Huruf " + ch);
      rowDiv.appendChild(b);
    }
    rows.appendChild(rowDiv);
  });
  rows.addEventListener("click", (e) => {
    const k = e.target.closest(".key");
    if (k) typeLetter(k.dataset.k);
  });
  document.querySelectorAll("[data-k]").forEach((b) => {
    b.addEventListener("click", () => {
      const k = b.dataset.k;
      if (k === "BACK") backspace();
      else if (k === "CHECK") doCheck();
    });
  });
}

/* ---------- keyboard fisik ---------- */
window.addEventListener("keydown", (e) => {
  if (e.key === "Backspace") { e.preventDefault(); backspace(); return; }
  if (/^[a-zA-Z]$/.test(e.key)) { typeLetter(e.key.toUpperCase()); return; }
  if (!state.cur) return;
  const { r, c } = state.cur;
  const size = state.puz.size;
  if (e.key === "ArrowRight") { e.preventDefault(); const n = stepFrom(r, c, "A", 1); if (n) { state.cur = n; state.dir = "A"; } }
  else if (e.key === "ArrowLeft") { e.preventDefault(); const n = stepFrom(r, c, "A", -1); if (n) { state.cur = n; state.dir = "A"; } }
  else if (e.key === "ArrowDown") { e.preventDefault(); const n = stepFrom(r, c, "D", 1); if (n) { state.cur = n; state.dir = "D"; } }
  else if (e.key === "ArrowUp") { e.preventDefault(); const n = stepFrom(r, c, "D", -1); if (n) { state.cur = n; state.dir = "D"; } }
  else if (e.key === "Enter") { e.preventDefault(); doCheck(); return; }
  else if (e.key === " ") { e.preventDefault(); state.dir = state.dir === "A" ? "D" : "A"; }
  else return;
  updateDirLabel();
  refreshCellClasses();
});

/* ---------- klue ---------- */
function renderClues() {
  const listA = $("clueListA");
  const listD = $("clueListD");
  listA.innerHTML = "";
  listD.innerHTML = "";
  for (const w of state.puz.words) {
    const item = document.createElement("div");
    item.className = "clueitem";
    item.dataset.wid = w.id;
    const num = document.createElement("span");
    num.className = "cnum2";
    num.textContent = w.num;
    const txt = document.createElement("span");
    txt.className = "ctext";
    txt.textContent = w.clue;
    item.appendChild(num);
    item.appendChild(txt);
    item.addEventListener("click", () => {
      state.dir = w.dir;
      state.cur = { r: w.r, c: w.c };
      updateDirLabel();
      refreshCellClasses();
      if (!isDesktop()) showKeyboard();
    });
    (w.dir === "A" ? listA : listD).appendChild(item);
  }
}
function updateClueCorrectMarks() {
  document.querySelectorAll(".clueitem").forEach((el) => {
    el.classList.toggle("correct-clue", state.correctWords.has(el.dataset.wid));
  });
}
function updateProgress() {
  const total = state.puz ? state.puz.words.length : 0;
  $("progress").textContent = `${state.correctWords.size}/${total} kata`;
}
function updateDirLabel() {
  $("toggleDir").textContent = "Arah: " + (state.dir === "A" ? "Mendatar" : "Menurun");
}

/* ---------- desktop detection ---------- */
function isDesktop() {
  return window.matchMedia("(min-width: 768px)").matches;
}

/* ---------- clue tab switching (mobile only) ---------- */
function showClueTab(dir) {
  // On desktop both lists are always visible via CSS, this is a no-op there
  if (isDesktop()) return;
  if (dir === "A") {
    $("tabA").classList.add("active");
    $("tabD").classList.remove("active");
    $("clueListA").classList.remove("hidden");
    $("clueListD").classList.add("hidden");
  } else {
    $("tabD").classList.add("active");
    $("tabA").classList.remove("active");
    $("clueListD").classList.remove("hidden");
    $("clueListA").classList.add("hidden");
  }
}

/* ---------- periksa ke server ---------- */
async function doCheck() {
  if (!state.puz) return;
  hideBanner();
  $("checkBtn").disabled = true;
  $("checkBtn").textContent = "Memeriksa…";
  try {
    const letters = state.letters.map((row, r) =>
      row.map((ch, c) => (state.puz.grid[r][c] === "#" ? "#" : ch || " ")).join("")
    );
    const res = await API.check(state.puz.date, letters);
    state.wrongWords = new Set();
    for (const w of res.words) {
      if (w.correct) state.correctWords.add(w.id);
      else state.wrongWords.add(w.id);
    }
    refreshCellClasses();
    updateClueCorrectMarks();
    updateProgress();
    track("check_result", { correct: res.correct, total: res.total });
    if (res.solved && !state.solved) {
      state.solved = true;
      celebrate();
    } else if (!res.solved) {
      showBanner("Masih ada kata yang belum pas. Cek sel merah — semangat! 💪");
    }
  } catch (err) {
    showBanner("⚠️ " + (err.message || "Gagal memeriksa. Cek koneksi."));
  } finally {
    $("checkBtn").disabled = false;
    $("checkBtn").textContent = "✓ Periksa";
  }
}

/* ---------- simpan & muat (ID unik) ---------- */
async function doSave() {
  if (!state.puz) return;
  hideBanner();
  try {
    const letters = state.letters.map((row, r) =>
      row.map((ch, c) => (state.puz.grid[r][c] === "#" ? "#" : ch || " ")).join("")
    );
    const res = await API.save(state.puz.date, letters);
    showModal(
      "Progres tersimpan",
      "Simpan kode ini untuk melanjutkan dari perangkat lain. Jangan sampai hilang ya!",
      res.save_id
    );
  } catch (err) {
    showBanner("⚠️ Gagal menyimpan: " + (err.message || "coba lagi"));
  }
}
function openLoad() {
  showModal("Muat progres", "Masukkan kode simpan yang kamu terima sebelumnya.", null, true);
}
async function doLoad(saveId) {
  hideBanner();
  try {
    const rec = await API.load(saveId.trim());
    if (rec.puzzle_id !== state.puz.date) {
      await loadPuzzle(rec.puzzle_id);
    }
    applyLetters(rec.letters);
    closeModal();
    showBanner("✅ Progres berhasil dimuat dari kode " + saveId.trim());
  } catch (err) {
    showBanner("⚠️ " + (err.message || "Kode tidak ditemukan. Cek lagi kodenya."));
  }
}

/* ---------- localStorage autosave ---------- */
function autoSaveLocal() {
  if (!state.puz) return;
  try {
    localStorage.setItem("tts-" + state.puz.date, JSON.stringify(state.letters));
  } catch (e) { /* storage penuh — abaikan */ }
}
function restoreLocal() {
  try {
    const raw = localStorage.getItem("tts-" + state.puz.date);
    if (raw) applyLetters(JSON.parse(raw));
  } catch (e) { /* abaikan */ }
}
function applyLetters(rows) {
  if (!state.puz || !Array.isArray(rows)) return;
  for (let r = 0; r < state.puz.size; r++) {
    for (let c = 0; c < state.puz.size; c++) {
      const ch = rows[r] && rows[r][c];
      state.letters[r][c] = typeof ch === "string" ? ch.replace(/[^A-Z]/g, "").slice(0, 1) : "";
    }
  }
  paintAll();
}
function paintAll() {
  for (let r = 0; r < state.puz.size; r++) for (let c = 0; c < state.puz.size; c++) paintCell(r, c);
}

/* ---------- modal ---------- */
function showModal(title, text, saveId, isLoad) {
  $("modalTitle").textContent = title;
  $("modalText").textContent = text;
  const body = $("modalBody");
  body.innerHTML = "";
  const box = document.createElement("div");
  box.className = "saveidbox";
  const input = document.createElement("input");
  input.type = "text";
  input.inputMode = "text";
  input.autocomplete = "off";
  input.spellcheck = false;
  if (isLoad) {
    input.placeholder = "Kode simpan, contoh: Ab3xYz9";
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") doLoad(input.value); });
  } else {
    input.value = saveId;
    input.readOnly = true;
  }
  const act = document.createElement("button");
  act.className = "ghost";
  if (isLoad) {
    act.textContent = "Muat";
    act.addEventListener("click", () => doLoad(input.value));
  } else {
    act.textContent = "Salin";
    act.addEventListener("click", () => {
      navigator.clipboard.writeText(saveId).then(() => {
        act.textContent = "Tersalin ✓";
        setTimeout(() => (act.textContent = "Salin"), 1500);
      });
    });
  }
  box.appendChild(input);
  box.appendChild(act);
  body.appendChild(box);
  $("modal").classList.remove("hidden");
}
function closeModal() { $("modal").classList.add("hidden"); }

/* ---------- selebrasi ---------- */
function celebrate() {
  track("puzzle_solved", { date: state.puz.date });
  const box = $("celebrate");
  const texts = [
    "Semua kata terjawab. Mantap jiwa!",
    "Keren! Otakmu encer banget.",
    "Luar biasa — TTS hari ini takluk!",
    "Proses berpikirmu juara. 🧠",
  ];
  $("celebrateText").textContent = texts[Math.floor(Math.random() * texts.length)];
  box.classList.remove("hidden");
  const colors = ["#C8102E", "#1B1B1B", "#2E7D32", "#F2C14E", "#4A6FA5"];
  for (let i = 0; i < 42; i++) {
    const p = document.createElement("div");
    p.className = "confetti";
    p.style.left = Math.random() * 100 + "vw";
    p.style.background = colors[i % colors.length];
    p.style.animationDuration = 1.6 + Math.random() * 1.8 + "s";
    p.style.animationDelay = Math.random() * 0.5 + "s";
    p.style.transform = "rotate(" + Math.random() * 360 + "deg)";
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 4200);
  }
  autoSaveLocal();
}

/* ---------- muat puzzle per tanggal ---------- */
async function loadPuzzle(date) {
  hideBanner();
  $("board").classList.add("loading");
  try {
    const puz = await API.puzzle(date);
    state.puz = puz;
    state.letters = Array.from({ length: puz.size }, () => Array(puz.size).fill(""));
    state.cur = null;
    state.dir = "A";
    state.correctWords = new Set();
    state.wrongWords = new Set();
    state.solved = false;
    $("dateLabel").textContent = fmtDate(parseDate(puz.date));
    $("dateInput").value = puz.date;
    renderBoard();
    renderClues();
    // pilih sel pertama otomatis
    for (let r = 0; r < puz.size && !state.cur; r++) {
      for (let c = 0; c < puz.size && !state.cur; c++) {
        if (puz.grid[r][c] === ".") state.cur = { r, c };
      }
    }
    restoreLocal();
    updateProgress();
    updateDirLabel();
    refreshCellClasses();
    track("puzzle_load", { date: puz.date, words: puz.words.length });
    // status info
    try {
      const info = await fetch("/api/info").then((r) => r.json());
      if (info.cycle && info.cycle > 0) {
        console.log(`TTS: ${info.total} puzzle tersedia, cycle ${info.cycle} hari dari epoch ${info.epoch}`);
      }
    } catch (e) { /* abaikan */ }
  } catch (err) {
    showBanner("⚠️ " + (err.message || "Gagal memuat puzzle."));
  } finally {
    $("board").classList.remove("loading");
  }
}

/* ---------- init ---------- */
function init() {
  buildKeyboard();
  $("prevDay").addEventListener("click", () => state.puz && loadPuzzle(addDays(state.puz.date, -1)));
  $("nextDay").addEventListener("click", () => state.puz && loadPuzzle(addDays(state.puz.date, 1)));
  $("todayBtn").addEventListener("click", () => loadPuzzle(todayStr()));
  $("dateInput").addEventListener("change", (e) => e.target.value && loadPuzzle(e.target.value));
  $("toggleDir").addEventListener("click", () => {
    state.dir = state.dir === "A" ? "D" : "A";
    updateDirLabel();
    refreshCellClasses();
  });
  $("checkBtn").addEventListener("click", doCheck);
  $("keyboardToggle").addEventListener("click", () => {
    const kb = $("keyboard");
    if (kb.classList.contains("hidden")) showKeyboard();
    else hideKeyboard();
  });
  $("saveBtn").addEventListener("click", doSave);
  $("loadBtn").addEventListener("click", openLoad);
  $("clearBtn").addEventListener("click", () => {
    if (!state.puz) return;
    for (let r = 0; r < state.puz.size; r++) for (let c = 0; c < state.puz.size; c++) state.letters[r][c] = "";
    state.correctWords = new Set();
    state.wrongWords = new Set();
    state.solved = false;
    paintAll();
    refreshCellClasses();
    updateProgress();
    autoSaveLocal();
    hideBanner();
  });
  $("tabA").addEventListener("click", () => showClueTab("A"));
  $("tabD").addEventListener("click", () => showClueTab("D"));
  $("modalClose").addEventListener("click", closeModal);
  $("celebrateClose").addEventListener("click", () => $("celebrate").classList.add("hidden"));

  // Auto-hide keyboard: klik/seruh di luar papan + keyboard + tombol toggle
  document.addEventListener("click", (e) => {
    if (!state.cur) return;
    if (e.target.closest("#board") || e.target.closest("#keyboard") || e.target.closest("#keyboardToggle")) return;
    if (e.target.closest(".clueitem") || e.target.closest(".actions")) return;
    // klik di area kosong → sembunyikan keyboard
    hideKeyboard();
    state.cur = null;
    refreshCellClasses();
  });

  loadPuzzle(todayStr());
}

document.addEventListener("DOMContentLoaded", init);
