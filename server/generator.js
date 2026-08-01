// ============================================================
// MESIN TTS: pengindeksan puzzle per tanggal.
// Puzzle sudah di-generate (data/puzzles.json, 400 puzzle).
// Jawaban TIDAK PERNAH bocor ke payload publik.
// ============================================================
const fs = require("fs");
const path = require("path");

let PUZZLES = null;
let PUZZLE_INDEX = {};

function loadPuzzles() {
  if (PUZZLES) return PUZZLES;
  const file = path.join(__dirname, "..", "data", "puzzles.json");
  PUZZLES = JSON.parse(fs.readFileSync(file, "utf8"));
  return PUZZLES;
}

function dateToIndex(dateStr) {
  // gunakan tanggal untuk menentukan indeks puzzle deterministik
  const epoch = new Date(Date.UTC(2026, 7, 1)); // 1 Agustus 2026
  const d = new Date(dateStr + "T00:00:00Z");
  const diffDays = Math.floor((d - epoch) / 86400000);
  const puzzles = loadPuzzles();
  // modulo, bisa negatif → bungkus
  return ((diffDays % puzzles.length) + puzzles.length) % puzzles.length;
}

function getPuzzle(dateStr) {
  const puzzles = loadPuzzles();
  if (!PUZZLE_INDEX[dateStr]) {
    const idx = dateToIndex(dateStr);
    const puz = puzzles[idx];
    PUZZLE_INDEX[dateStr] = { ...puz, date: dateStr, idx };
  }
  return PUZZLE_INDEX[dateStr];
}

// ---------- Payload publik (TANPA jawaban) ----------
function buildPublicPuzzle(puz) {
  return {
    date: puz.date,
    size: 11,
    grid: puz.grid,
    numbers: puz.numbers,
    words: puz.words.map((w) => ({
      id: w.id,
      num: w.num,
      dir: w.dir,
      r: w.r,
      c: w.c,
      len: w.len,
      clue: w.clue,
    })),
  };
}

// ---------- Pemeriksaan jawaban ----------
function normalizeLetter(ch) {
  if (typeof ch !== "string") return "";
  return ch.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 1);
}

function checkPuzzle(puz, letters) {
  const size = 11;
  let rows;
  if (Array.isArray(letters) && letters.length === size) {
    rows = letters.map((row) =>
      typeof row === "string"
        ? row.split("")
        : Array.isArray(row)
          ? row.map(normalizeLetter)
          : Array(size).fill("")
    );
  } else if (Array.isArray(letters) && letters.length === size * size) {
    rows = [];
    for (let r = 0; r < size; r++) {
      rows.push(letters.slice(r * size, (r + 1) * size).map(normalizeLetter));
    }
  } else {
    return { error: "format huruf tidak valid" };
  }

  const wordResults = puz.words.map((w) => {
    let correct = true;
    for (let i = 0; i < w.len; i++) {
      const r = w.dir === "A" ? w.r : w.r + i;
      const c = w.dir === "A" ? w.c + i : w.c;
      if ((rows[r][c] || "") !== w.answer[i]) {
        correct = false;
        break;
      }
    }
    return { id: w.id, num: w.num, dir: w.dir, correct };
  });

  const correctCount = wordResults.filter((w) => w.correct).length;
  return {
    total: wordResults.length,
    correct: correctCount,
    solved: correctCount === wordResults.length,
    words: wordResults,
  };
}

module.exports = { getPuzzle, buildPublicPuzzle, checkPuzzle, loadPuzzles, dateToIndex };
