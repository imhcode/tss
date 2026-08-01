// ============================================================
// PRE-SOLVED PUZZLE GENERATOR — layout-first, kata disimpan.
// Setiap puzzle = {grid, numbers, words: [{dir,r,c,len,clue,answer}]}
// Menghasilkan N puzzle (default 400 → cukup 1 tahun + variasi).
// Output: data/puzzles.json (server-only, berisi jawaban)
// Usage: node scripts/make_puzzles.js [count]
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
const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

const WORDS = BANK.map((e) => ({ a: e.a, c: e.c, len: e.a.length }));
const byLen = {};
for (const w of WORDS) (byLen[w.len] = byLen[w.len] || []).push(w);

function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Numbering: beri nomor pada sel yang menjadi start sebuah kata
function numberGrid(grid) {
  const numGrid = Array.from({ length: SIZE }, () => Array(SIZE).fill(0));
  let num = 0;
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if (grid[r][c] === "#") continue;
      const startA = c === 0 || grid[r][c - 1] === "#";
      const startD = r === 0 || grid[r - 1][c] === "#";
      const lenA = startA ? (function () { let l = 0; for (let cc = c; cc < SIZE && grid[r][cc] === "."; cc++) l++; return l >= 3 ? l : 0; })() : 0;
      const lenD = startD ? (function () { let l = 0; for (let rr = r; rr < SIZE && grid[rr][c] === "."; rr++) l++; return l >= 3 ? l : 0; })() : 0;
      if (lenA >= 3 || lenD >= 3) numGrid[r][c] = ++num;
    }
  }
  return numGrid;
}

function buildPuzzle(rng, avoidAnswers) {
  for (let attempt = 0; attempt < 300; attempt++) {
    const letters = {}; // "r,c" -> char
    const placed = [];
    const used = new Set();
    const usedClues = new Set();

    // --- seed: kata panjang horizontal di tengah ---
    const seedWords = shuffle(byLen[8] ? [...(byLen[8], byLen[9] || [])].flat() : (byLen[9] || []), rng).slice();
    // gabungkan 8 dan 9 utk seed
    const seedPool = shuffle([...(byLen[8] || []), ...(byLen[9] || [])], rng);
    let seed = null;
    for (const w of seedPool) {
      const r = 3 + Math.floor(rng() * 4);
      const c = Math.floor(rng() * (SIZE - w.len + 1));
      seed = { dir: "A", r, c, word: w.a, clue: w.c, len: w.len };
      break;
    }
    if (!seed) continue;
    for (let i = 0; i < seed.len; i++) letters[`${seed.r},${seed.c + i}`] = seed.word[i];
    placed.push(seed);
    used.add(seed.word);
    usedClues.add(seed.clue);

    let stuck = 0;
    while (placed.length < 20 && stuck < 80) {
      // ambil kata acak dari placed, cari crossing
      const base = placed[Math.floor(rng() * placed.length)];
      const i = Math.floor(rng() * base.len);
      const br = base.dir === "A" ? base.r : base.r + i;
      const bc = base.dir === "A" ? base.c + i : base.c;
      const crossChar = letters[`${br},${bc}`];
      const ndir = base.dir === "A" ? "D" : "A";

      // coba semua panjang 3-9
      const lens = shuffle([3, 4, 5, 6, 7, 8, 9], rng);
      let found = false;
      for (const L of lens) {
        if (ndir === "D" && L > SIZE - br) continue;
        if (ndir === "A" && L > SIZE - bc) continue;
        // (br,bc) pada indeks j dari kata baru
        for (const j of shuffle([...Array(L).keys()], rng)) {
          const sr = ndir === "D" ? br - j : br;
          const sc = ndir === "D" ? bc : bc - j;
          if (sr < 0 || sc < 0) continue;
          if (ndir === "D" && sr + L > SIZE) continue;
          if (ndir === "A" && sc + L > SIZE) continue;
          // kandidat
          const cands = shuffle((byLen[L] || []).filter((w) => w.a[j] === crossChar && !used.has(w.a) && !(avoidAnswers && avoidAnswers.has(w.a)) && !usedClues.has(w.c)), rng);
          for (const cand of cands) {
            // cek sel
            let ok = true;
            const cells = [];
            for (let k = 0; k < L; k++) {
              const nr = ndir === "D" ? sr + k : sr;
              const nc = ndir === "A" ? sc + k : sc;
              const key = `${nr},${nc}`;
              if (k === j) {
                if (letters[key] !== crossChar) { ok = false; break; }
              } else if (letters[key] !== undefined) { ok = false; break; }
              cells.push([nr, nc]);
            }
            if (!ok) continue;
            // cek adjacency: tidak boleh ada huruf di tetangga ortogonal
            // kecuali cell itu bagian dari kata ini atau kata dasar
            const baseSet = new Set();
            for (let k = 0; k < base.len; k++) {
              baseSet.add(base.dir === "A" ? `${base.r},${base.c + k}` : `${base.r + k},${base.c}`);
            }
            for (const [nr, nc] of cells) {
              for (const [dr, dc] of DIRS4) {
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
            // cek: tidak boleh membentuk kata tak diinginkan
            // (huruf di paralel akan membentuk crossing lain → skip jika ada huruf paralel)
            // tempatkan
            for (let k = 0; k < L; k++) {
              const nr = ndir === "D" ? sr + k : sr;
              const nc = ndir === "A" ? sc + k : sc;
              letters[`${nr},${nc}`] = cand.a[k];
            }
            placed.push({ dir: ndir, r: sr, c: sc, word: cand.a, clue: cand.c, len: L });
            used.add(cand.a);
            usedClues.add(cand.c);
            found = true;
            break;
          }
          if (found) break;
        }
        if (found) break;
      }
      if (found) stuck = 0;
      else stuck++;
    }

    if (placed.length < 14) continue;

    // --- bangun grid ---
    const grid = [];
    for (let r = 0; r < SIZE; r++) {
      let row = "";
      for (let c = 0; c < SIZE; c++) row += letters[`${r},${c}`] !== undefined ? "." : "#";
      grid.push(row);
    }

    // --- validasi runs = placed ---
    let runsOk = true;
    for (let r = 0; r < SIZE; r++) {
      let c = 0;
      while (c < SIZE) {
        if (grid[r][c] === ".") {
          let c2 = c;
          while (c2 < SIZE && grid[r][c2] === ".") c2++;
          const len = c2 - c;
          if (len >= 3 && !placed.some((w) => w.dir === "A" && w.r === r && w.c === c && w.len === len)) { runsOk = false; break; }
          c = c2;
        } else c++;
      }
      if (!runsOk) break;
    }
    if (runsOk) {
      for (let c = 0; c < SIZE; c++) {
        let r = 0;
        while (r < SIZE) {
          if (grid[r][c] === ".") {
            let r2 = r;
            while (r2 < SIZE && grid[r2][c] === ".") r2++;
            const len = r2 - r;
            if (len >= 3 && !placed.some((w) => w.dir === "D" && w.r === r && w.c === c && w.len === len)) { runsOk = false; break; }
            r = r2;
          } else r++;
        }
        if (!runsOk) break;
      }
    }
    if (!runsOk) continue;

    // --- numbering ---
    const numGrid = numberGrid(grid.map((row) => row.split("")));

    // --- words output ---
    const words = placed.map((w) => {
      const cells = [];
      for (let i = 0; i < w.len; i++) cells.push(w.dir === "A" ? [w.r, w.c + i] : [w.r + i, w.c]);
      return {
        id: w.dir + numGrid[w.r][w.c],
        num: numGrid[w.r][w.c],
        dir: w.dir,
        r: w.r, c: w.c, len: w.len,
        clue: w.clue,
        answer: w.word,
      };
    });

    return {
      grid,
      numbers: numGrid, // 2D array of int (bukan string!)
      words: words.sort((a, b) => a.num - b.num || (a.dir < b.dir ? -1 : 1)),
      wordCount: words.length,
    };
  }
  return null;
}

// ---- main ----
const COUNT = parseInt(process.argv[2] || "400", 10);
const rng = mulberry32(20260801);
const puzzles = [];
const recent = []; // sliding window of recent answers
const WINDOW = 30;

for (let i = 0; i < COUNT * 3 && puzzles.length < COUNT; i++) {
  const avoid = new Set(recent);
  const puz = buildPuzzle(rng, avoid);
  if (!puz) {
    // fallback tanpa avoid
    const p2 = buildPuzzle(rng, null);
    if (!p2) continue;
    puzzles.push(p2);
    for (const w of p2.words) { recent.push(w.answer); if (recent.length > WINDOW * 20) recent.shift(); }
  } else {
    puzzles.push(puz);
    for (const w of puz.words) { recent.push(w.answer); if (recent.length > WINDOW * 20) recent.shift(); }
  }
  if (puzzles.length % 20 === 0) console.error(`  ${puzzles.length}/${COUNT}...`);
}

if (puzzles.length < COUNT) {
  console.error(`Hanya menghasilkan ${puzzles.length}/${COUNT} puzzle`);
}

// simpan
fs.mkdirSync(path.join(__dirname, "../data"), { recursive: true });
fs.writeFileSync(path.join(__dirname, "../data/puzzles.json"), JSON.stringify(puzzles));
const stat = fs.statSync(path.join(__dirname, "../data/puzzles.json"));
console.log(`Tersimpan ${puzzles.length} puzzle (${(stat.size / 1024).toFixed(1)} KB) → data/puzzles.json`);
console.log("Rata-rata kata/puzzle:", (puzzles.reduce((s, p) => s + p.wordCount, 0) / puzzles.length).toFixed(1));
