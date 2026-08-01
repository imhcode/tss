// ============================================================
// Pembuat TEMPLATE TTS 11x11 — LAYOUT-FIRST
// Kata-kata bank ditempatkan dulu (crossing nyata), lalu grid
// dibentuk dari kata tsb → struktur DIJAMIN pernah terisi.
// Hasil → server/templates.json (grid saja; isi kata per tanggal
// ditentukan ulang oleh solver di generator.js)
// Usage: node scripts/make_templates.js
// ============================================================
const fs = require("fs");
const path = require("path");
const BANK = require("../server/bank.js");

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SIZE = 11;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// Stok bank per panjang
const byLenCount = {};
for (const e of BANK) byLenCount[e.a.length] = (byLenCount[e.a.length] || 0) + 1;
const LEN_CAPS = {
  3: Math.min(8, Math.floor(byLenCount[3] / 3)),
  4: Math.min(10, Math.floor(byLenCount[4] / 5)),
  5: Math.min(10, Math.floor(byLenCount[5] / 6)),
  6: Math.min(10, Math.floor(byLenCount[6] / 5)),
  7: Math.min(8, Math.floor(byLenCount[7] / 3)),
  8: Math.min(6, Math.floor(byLenCount[8] / 3)),
  9: Math.min(4, Math.floor(byLenCount[9] / 5)),
};

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function layoutTemplate(rng) {
  for (let attempt = 0; attempt < 400; attempt++) {
    const letters = {}; // "r,c" -> char
    const placed = []; // {dir, r, c, word, len}
    const usedWords = new Set();
    const cellsOf = (w) => {
      const out = [];
      for (let i = 0; i < w.len; i++) out.push(w.dir === "A" ? [w.r, w.c + i] : [w.r + i, w.c]);
      return out;
    };

    // --- kata pertama: panjang (8-9) horizontal di tengah area ---
    const longWords = BANK.filter((e) => e.a.length >= 8);
    shuffle(longWords, rng);
    let first = null;
    for (const w of longWords) {
      const len = w.a.length;
      const c = Math.floor(rng() * (SIZE - len + 1));
      const r = 3 + Math.floor(rng() * 4);
      if (c + len > SIZE) continue;
      first = { dir: "A", r, c, word: w.a, len };
      break;
    }
    if (!first) continue;
    for (let i = 0; i < first.len; i++) letters[`${first.r},${first.c + i}`] = first.word[i];
    placed.push(first);
    usedWords.add(first.word);

    // --- tempatkan kata berikutnya, menyilang kata yang sudah ada ---
    let stuck = 0;
    while (placed.length < 22 && stuck < 60) {
      const base = placed[Math.floor(rng() * placed.length)];
      const baseCells = cellsOf(base);
      const baseIdx = Math.floor(rng() * baseCells.length);
      const [br, bc] = baseCells[baseIdx];
      const crossLetter = letters[`${br},${bc}`];
      const ndir = base.dir === "A" ? "D" : "A";
      const maxLen = Math.min(9, ndir === "D" ? SIZE - br + 1 : SIZE - bc + 1); // panjang maks dari posisi ke tepi
      // coba semua panjang 3..maxLen
      const lens = [];
      for (let l = 3; l <= maxLen; l++) lens.push(l);
      shuffle(lens, rng);
      let placedAny = false;
      for (const L of lens) {
        // posisi start: cell (br,bc) harus di indeks i dari kata baru
        for (const i of shuffle([...Array(L).keys()], rng)) {
          const sr = ndir === "D" ? br - i : bc - i;
          const sc = ndir === "D" ? bc : br;
          const rr = ndir === "D" ? sr : br;
          const cc = ndir === "D" ? bc : sc;
          if (rr < 0 || cc < 0 || rr + (ndir === "D" ? L : 1) > SIZE || cc + (ndir === "A" ? L : 1) > SIZE) continue;
          if (rr < 0 || cc < 0) continue;
          // kandidat kata dari bank dengan huruf silang cocok
          const cands = BANK.filter((e) => e.a.length === L && e.a[i] === crossLetter && !usedWords.has(e.a));
          shuffle(cands, rng);
          for (const cand of cands) {
            // cek semua sel kosong & aturan no-adjacency
            const cells = [];
            let ok = true;
            for (let k = 0; k < L; k++) {
              const nr = ndir === "D" ? rr + k : rr;
              const nc = ndir === "D" ? cc : cc + k;
              if (nr < 0 || nr >= SIZE || nc < 0 || nc >= SIZE) { ok = false; break; }
              const key = `${nr},${nc}`;
              if (k === i) {
                if (letters[key] !== crossLetter) { ok = false; break; }
              } else if (letters[key] !== undefined) { ok = false; break; }
              cells.push([nr, nc]);
            }
            if (!ok) continue;
            // no-adjacency: tetangga ortogonal sel baru harus kosong/anggota kata baru/anggota kata dasar
            const baseSet = new Set(baseCells.map(([x, y]) => `${x},${y}`));
            for (const [nr, nc] of cells) {
              for (const [dr, dc] of DIRS) {
                const ar = nr + dr, ac = nc + dc;
                if (ar < 0 || ar >= SIZE || ac < 0 || ac >= SIZE) continue;
                const akey = `${ar},${ac}`;
                if (letters[akey] === undefined) continue;
                const inNew = cells.some(([x, y]) => x === ar && y === ac);
                const inBase = baseSet.has(akey);
                if (!inNew && !inBase) { ok = false; break; }
              }
              if (!ok) break;
            }
            if (!ok) continue;
            // tempatkan
            for (let k = 0; k < L; k++) {
              const nr = ndir === "D" ? rr + k : rr;
              const nc = ndir === "D" ? cc : cc + k;
              letters[`${nr},${nc}`] = cand.a[k];
            }
            placed.push({ dir: ndir, r: rr, c: cc, word: cand.a, len: L });
            usedWords.add(cand.a);
            placedAny = true;
            break;
          }
          if (placedAny) break;
        }
        if (placedAny) break;
      }
      if (placedAny) stuck = 0;
      else stuck++;
    }

    if (placed.length < 14 || placed.length > 22) continue;

    // --- bangun grid 11x11 ---
    const grid = [];
    for (let r = 0; r < SIZE; r++) {
      let row = "";
      for (let c = 0; c < SIZE; c++) row += letters[`${r},${c}`] !== undefined ? "." : "#";
      grid.push(row);
    }

    // --- validasi: semua run == kata yang ditempatkan ---
    const runs = [];
    for (let r = 0; r < SIZE; r++) { let c = 0; while (c < SIZE) { if (grid[r][c] === ".") { let c2 = c; while (c2 < SIZE && grid[r][c2] === ".") c2++; runs.push({ dir: "A", r, c, len: c2 - c }); c = c2; } else c++; } }
    for (let c = 0; c < SIZE; c++) { let r = 0; while (r < SIZE) { if (grid[r][c] === ".") { let r2 = r; while (r2 < SIZE && grid[r2][c] === ".") r2++; runs.push({ dir: "D", r, c, len: r2 - r }); r = r2; } else r++; } }
    // setiap run harus sama dengan salah satu kata (posisi & panjang)
    let runsOk = runs.length === placed.length * 2 ? false : true; // jumlah run = 2x kata jika semua kata silang penuh... sebenarnya tidak harus
    runsOk = runs.every((run) => {
      return placed.some((w) => w.dir === run.dir && w.r === run.r && w.c === run.c && w.len === run.len);
    });
    if (!runsOk) continue;
    if (runs.length < 20 || runs.length > 40) continue;
    if (runs.some((x) => x.len < 3 || x.len > 9)) continue;

    // cek stok bank
    const lenCount = {};
    for (const x of runs) lenCount[x.len] = (lenCount[x.len] || 0) + 1;
    let stockOk = true;
    for (const [len, n] of Object.entries(lenCount)) {
      if (n > (LEN_CAPS[len] ?? 99)) { stockOk = false; break; }
    }
    if (!stockOk) continue;

    // konektivitas
    const seen = Array.from({ length: SIZE }, () => Array(SIZE).fill(false));
    let start = null;
    for (let r = 0; r < SIZE && !start; r++) for (let c = 0; c < SIZE && !start; c++) if (grid[r][c] === ".") start = [r, c];
    const q = [start];
    let cnt = 0;
    seen[start[0]][start[1]] = true;
    while (q.length) {
      const [r, c] = q.pop(); cnt++;
      for (const [dr, dc] of DIRS) {
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < SIZE && nc >= 0 && nc < SIZE && grid[nr][nc] === "." && !seen[nr][nc]) { seen[nr][nc] = true; q.push([nr, nc]); }
      }
    }
    let totalWhite = 0;
    for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) if (grid[r][c] === ".") totalWhite++;
    if (cnt !== totalWhite) continue;

    return { grid, words: placed.map((w) => ({ dir: w.dir, r: w.r, c: w.c, len: w.len })) };
  }
  return null;
}

// ---- main ----
const rng = mulberry32(20260801);
const templates = [];
const seen = new Set();
for (let i = 0; i < 600 && templates.length < 6; i++) {
  const t = layoutTemplate(rng);
  if (!t) continue;
  const sig = t.grid.join("|");
  if (seen.has(sig)) continue;
  seen.add(sig);
  t.id = "T" + (templates.length + 1);
  templates.push(t);
}

if (templates.length < 6) {
  console.error("Gagal menghasilkan 6 template, baru " + templates.length);
  process.exit(1);
}

for (const t of templates) {
  console.log("── " + t.id + " ──");
  console.log(t.grid.join("\n"));
  console.log("words:", t.words.length, "| grid:", t.grid.join("").split("#").length - 1 + " black");
  console.log();
}

fs.writeFileSync(path.join(__dirname, "../server/templates.json"), JSON.stringify(templates.map((t) => ({ id: t.id, grid: t.grid })), null, 1));
console.log("Saved", templates.length, "templates → server/templates.json");
