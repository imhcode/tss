// Validasi bank soal: cek duplikat, karakter, dan histogram panjang.
// Usage: node scripts/validate_bank.js
const BANK = require("../server/bank.js");

let errors = [];
const seen = new Map();

for (const [i, e] of BANK.entries()) {
  const a = e.a.toUpperCase();
  if (!/^[A-Z]+$/.test(a)) {
    errors.push(`[${i}] Jawaban bukan A-Z: "${e.a}" (${e.c})`);
    continue;
  }
  if (a.length < 3 || a.length > 11) {
    errors.push(`[${i}] Panjang ${a.length} di luar 3-11: "${a}" (${e.c})`);
  }
  if (seen.has(a)) {
    errors.push(`DUPLIKAT: "${a}" → idx ${seen.get(a)} & ${i} (${e.c})`);
  } else {
    seen.set(a, i);
  }
}

const hist = {};
for (const a of seen.keys()) {
  const l = a.length;
  hist[l] = (hist[l] || 0) + 1;
}

console.log(`Total entri: ${BANK.length}`);
console.log(`Unik: ${seen.size}`);
console.log("Histogram panjang:");
for (let l = 3; l <= 11; l++) {
  console.log(`  ${l} huruf: ${hist[l] || 0}`);
}

if (errors.length) {
  console.error("\n=== ERROR ===");
  for (const e of errors) console.error("  " + e);
  process.exit(1);
} else {
  console.log("\nBANK VALID ✅");
}
