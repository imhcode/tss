# Teka-Teki Silang Nusantara (TSS)

**Teka Teki Silang Bahasa Indonesia** — teka-teki silang harian 11×11 yang bisa langsung dipakai: server Node.js zero-dependency, jawaban tersimpan rapat di server (tidak pernah bocor ke browser), dan 400 puzzle pre-solved siap dimainkan selama lebih dari setahun.

[![MIT License](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Node.js](https://img.shields.io/badge/Node.js-22-green)
![Docker](https://img.shields.io/badge/Docker-compose-blue)

---

## Daftar Isi

- [Fitur](#fitur)
- [Struktur Proyek](#struktur-proyek)
- [Cara Pakai — Lokal](#cara-pakai--lokal)
- [Cara Pakai — Docker](#cara-pakai--docker)
- [Konfigurasi `.env`](#konfigurasi-env)
- [Cara Generate Soal](#cara-generate-soal)
  - [1. Tambah/Kelola Bank Soal](#1-tambahkelola-bank-soal)
  - [2. Validasi Bank](#2-validasi-bank)
  - [3. Buat Template Layout](#3-buat-template-layout)
  - [4. Generate Puzzle](#4-generate-puzzle)
- [API](#api)
- [Cache & Versioning Aset](#cache--versioning-aset)
- [Testing](#testing)
- [Deployment](#deployment)
- [Keamanan](#keamanan)
- [Troubleshooting](#troubleshooting)

---

## Fitur

- **Puzzle harian deterministik** — 400 puzzle ter-generate, dipilih berdasarkan tanggal (`2026-08-01` sebagai epoch, berulang otomatis setiap 400 hari).
- **Jawaban aman di server** — payload `/api/puzzle` tidak pernah berisi jawaban; pengecekan dilakukan di server (`/api/check`).
- **Simpan & muat progres** — kode save unik (base64url 6 byte) bisa dipakai lintas perangkat; autosave ke `localStorage` juga tersedia.
- **Keyboard on-screen** untuk mobile + dukungan keyboard fisik (panah, ketik huruf, spasi ganti arah, Enter periksa).
- **Klue mendatar/menurun** dengan tab di mobile dan dua kolom di desktop; sorot kata aktif + gulir otomatis.
- **Umpan balik per kata** — sel hijau untuk kata benar, merah untuk salah (saat dicek), garis hijau untuk kata tuntas.
- **Konfeti selebrasi** 🎉 saat semua kata terjawab.
- **Keamanan** — CSP ketat (tanpa `unsafe-inline`), rate limit, header keamanan lengkap.
- **Analytics opsional** — Google Analytics GA4 lewat `.env` (pageview + event interaksi pemain).
- **Cache-busting versi aset** — ganti `ASSET_VERSION` di `.env` agar browser otomatis memuat CSS/JS baru.
- **Mobile-first** — desain editorial, responsive, dukungan `safe-area-inset`.

---

## Struktur Proyek

```
tekateki/
├── server/                  # Backend (zero-dependency Node.js)
│   ├── server.js            # HTTP server + routing + API + keamanan + .env loader
│   ├── generator.js         # Seleksi puzzle per tanggal + pemeriksaan jawaban
│   ├── bank.js              # BANK SOAL (387 entri {a, c}) — HANYA di server
│   └── templates.json       # 6 layout grid 11x11 (dihasilkan make_templates.js)
├── scripts/                 # Generator & validator
│   ├── make_puzzles.js      # Generate N puzzle pre-solved → data/puzzles.json
│   ├── make_templates.js    # Generate template layout 11x11 → server/templates.json
│   └── validate_bank.js     # Validasi bank: duplikat, karakter, histogram
├── public/                  # Frontend (statis)
│   ├── index.html           # Halaman utama
│   ├── app.js               # Logika permainan (papan, klue, keyboard, save)
│   ├── styles.css           # Gaya editorial mobile-first
│   └── analytics.js         # Helper event GA4 (no-op jika GA nonaktif)
├── data/                    # Dibuat saat generate/build (GITIGNORED)
│   ├── puzzles.json         # Database puzzle berisi jawaban — hanya di server
│   ├── meta.json            # Metadata generator (epoch, cycle, size, dll)
│   └── saves.json           # Progres tersimpan (kode save)
├── tests/
│   └── e2e_test.py          # E2E Playwright (49 tes)
├── Dockerfile               # Build image + generate 400 puzzle saat build
├── docker-compose.yml       # Orkestrasi (port 3120, volume data)
└── .env.example             # Template konfigurasi → salin ke .env
```

---

## Cara Pakai — Lokal

Persyaratan: **Node.js 18+** (tanpa npm install — zero dependency).

```bash
# 1. (Opsional) buat data puzzle dulu
node scripts/make_puzzles.js 400

# 2. Jalankan server
node server/server.js
```

Buka **http://localhost:3000** (ubah port dengan env `PORT`).

Jika `data/puzzles.json` belum ada, server tetap berjalan tetapi `/api/puzzle` akan mengembalikan error — pastikan data sudah di-generate.

---

## Cara Pakai — Docker

```bash
cp .env.example .env      # sesuaikan isi .env
docker compose up -d --build
```

- Situs: **http://localhost:3120** (network host, PORT=3120 di compose).
- Saat build, image otomatis **men-generate 400 puzzle** ke `/app/data`.
- Data (puzzle + saves) disimpan di volume **`tekateki-data`** — bertahan antar rebuild.

---

## Konfigurasi `.env`

Salin `.env.example` menjadi `.env`, lalu sesuaikan:

| Variabel | Default | Keterangan |
|---|---|---|
| `ASSET_VERSION` | `1` | Versi aset CSS/JS. **Naikkan setiap deploy update frontend** agar browser tidak memakai cache lama (cache-busting `?v=`). |
| `GA_MEASUREMENT_ID` | *(kosong)* | Measurement ID GA4 (format `G-XXXXXXX`). **Kosongkan = tracking nonaktif** (blok Google tag tidak ikut tersaji). |
| `PORT` | `3000` | Port HTTP server. |
| `DATA_DIR` | `./data` | Direktori data (puzzles.json, saves.json). |
| `TZ` | system | Zona waktu (contoh `Asia/Jakarta`). |

> `.env` tidak di-commit (ada di `.gitignore`). `.env.example` adalah referensinya.

**Alur deploy update frontend:**
1. Ubah kode di `public/`.
2. Naikkan `ASSET_VERSION` di `.env` (mis. `1` → `2`).
3. Rebuild: `docker compose up -d --build`.
4. Browser pengunjung otomatis memuat CSS/JS baru di kunjungan berikutnya (HTML selalu `no-cache`).

---

## Cara Generate Soal

Alur lengkapnya: **bank soal → validasi → template layout → generate puzzle**.

### 1. Tambah/Kelola Bank Soal

Buka `server/bank.js` — format tiap entri:

```js
{ a: "RENDANG", c: "Masakan Padang berkuah santan pedas, dimasak berjam-jam" },
{ a: "PEMPEK",  c: "Makanan khas Palembang dari ikan" },
```

Aturan wajib (dicek `validate_bank.js`):
- **`a`** = jawaban: hanya huruf `A-Z` (tanpa spasi, angka, atau diakritik), panjang **3–11**.
- **`c`** = clue: teks bebas bahasa Indonesia.
- Jawaban harus **unik** (tidak boleh duplikat).
- Semakin banyak variasi panjang kata, semakin rapi puzzle yang dihasilkan (target panjang 3–9 paling sering dipakai).

### 2. Validasi Bank

```bash
node scripts/validate_bank.js
```

Output: total entri, jumlah unik, histogram panjang, dan daftar error (duplikat/karakter/panjang). Keluar dengan kode 1 jika ada masalah.

### 3. Buat Template Layout

```bash
node scripts/make_templates.js
```

Menghasilkan **6 template grid 11×11** ke `server/templates.json`. Prosesnya *layout-first*: kata-kata dari bank ditempatkan saling menyilang (dengan aturan no-adjacency), lalu grid dibentuk dari kata tersebut — jadi struktur dijamin valid. *Templates saat ini sudah ada; jalankan ulang hanya jika ingin regenerate.*

### 4. Generate Puzzle

```bash
node scripts/make_puzzles.js        # default 400
node scripts/make_puzzles.js 100    # jumlah custom
```

Menghasilkan `data/puzzles.json` berisi N puzzle **pre-solved**:
- Setiap puzzle: `{grid, numbers, words: [{id, num, dir, r, c, len, clue, answer}]}`.
- Algoritma: seed kata panjang (8–9 huruf) di tengah, lalu kata lain menyilang (3–9 huruf), cek no-adjacency, validasi semua run cocok dengan kata, **numbering otomatis** (sel start kata bernomor), dan menghindari pengulangan jawaban di **30 puzzle terakhir**.
- Deterministik: seed `20260801` → hasil sama di semua mesin. Inilah yang membuat puzzle harian konsisten (lihat `dateToIndex()` di `server/generator.js`: `(selisih hari dari 2026-08-01) mod 400`).
- `data/meta.json` mencatat metadata generator (epoch, cycle, size, jumlah bank).

> ⚠️ `data/puzzles.json` berisi jawaban — **jangan commit**, jangan expose (sudah di `.gitignore`, dan server hanya menyajikan versi publik tanpa jawaban).

---

## API

Semua response `Cache-Control: no-store`, JSON `application/json`.

| Method | Endpoint | Deskripsi |
|---|---|---|
| GET | `/api/info` | Info puzzle: total, size, epoch, cycle. |
| GET | `/api/today` | Tanggal hari ini (server timezone). |
| GET | `/api/puzzle?date=YYYY-MM-DD` | Puzzle publik (TANPA jawaban). |
| POST | `/api/check` | Periksa jawaban: `{id, letters}` → hasil per kata + `solved`. |
| POST | `/api/save` | Simpan progres: `{id, letters}` → `{save_id}`. |
| GET | `/api/save/:saveId` | Muat progres berdasarkan kode save. |

### Contoh

```bash
# Ambil puzzle
curl "http://localhost:3120/api/puzzle?date=2026-08-01"
# → { date, size: 11, grid: [...], numbers: [...], words: [{id, num, dir, r, c, len, clue}] }
#   (tidak ada field "answer")

# Periksa jawaban
curl -X POST http://localhost:3120/api/check \
  -H "Content-Type: application/json" \
  -d '{"id":"2026-08-01","letters":["###########", ...]}'
# → { total, correct, solved, words: [{id, num, dir, correct}] }

# Simpan & muat
curl -X POST http://localhost:3120/api/save \
  -H "Content-Type: application/json" \
  -d '{"id":"2026-08-01","letters":[...]}'
# → { save_id: "auKm7JdY" }
curl "http://localhost:3120/api/save/auKm7JdY"
# → { puzzle_id, letters, updatedAt }
```

**Format `letters`:** array 11 string, masing-masing 11 karakter (`#` = sel hitam, ` ` = kosong, `A-Z` = huruf). Jawaban benar **hanya** dikonfirmasi oleh server.

---

## Cache & Versioning Aset

| Aset | Header | Perilaku |
|---|---|---|
| `index.html` | `Cache-Control: no-cache` | Selalu re-fetch → selalu dapat HTML terbaru |
| `styles.css`, `app.js`, `analytics.js` | `public, max-age=3600` + `?v=N` | Cache 1 jam; versi baru terdeteksi dari `?v=` di HTML |
| API | `no-store` | Tidak pernah di-cache |

Ganti `ASSET_VERSION` di `.env` → browser pengunjung otomatis memuat aset baru tanpa hard refresh. Tanpa bump, cache lama bertahan maksimal 1 jam.

---

## Testing

E2E dengan Playwright (Python): API, keamanan header/CSP, papan & jumlah sel, keyboard, input huruf, navigasi tanggal, dsb.

```bash
pip install playwright
playwright install chromium

python3 tests/e2e_test.py
```

- Server test otomatis dijalankan di port **3199** (atau set `TTS_URL`).
- Output: `✅ SEMUA TEST LULUS (49 passed)`.

---

## Deployment

- **Dockerfile**: `node:22-alpine`, generate 400 puzzle saat build, healthcheck (`/api/info`), `ARG ASSET_VERSION` diisi compose dari `.env`.
- **docker-compose**: `network_mode: host`, PORT 3120, volume `tekateki-data`, env `GA_MEASUREMENT_ID` dari `.env` (ubah tanpa rebuild).
- **Rebuild & prune**:

```bash
docker compose up -d --build
docker image prune -f && docker builder prune -f
```

> Jika ada perubahan format data puzzle, hapus volume basi sekali: `docker compose down && docker volume rm tekateki_tekateki-data` — **hati-hati: menyelami juga `saves.json`** (backup dulu: `docker cp tekateki:/app/data/saves.json .`).

---

## Keamanan

- **Jawaban tidak pernah dikirim ke browser** — hanya server yang memeriksa.
- **CSP ketat**: `default-src 'self'`; script hanya dari `'self'` + `googletagmanager.com` (inline GA diizinkan via hash SHA-256, tanpa `'unsafe-inline'`).
- **Header keamanan**: `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy` (+ HSTS jika HTTPS).
- **Rate limit**: 240 request/menit/IP untuk API; maks 30 save/jam/IP (anti-abuse).
- **Traversal path** dicegah di serve file statis.

---

## Troubleshooting

| Gejala | Solusi |
|---|---|
| Puzzle gagal dimuat ("puzzle gagal dibuat") | `data/puzzles.json` belum ada → `node scripts/make_puzzles.js 400` atau rebuild image. |
| Angka 2 digit terbelah di papan (`10` jadi `[1][0]`) | Data lama format string di volume → hapus volume `tekateki-data` lalu rebuild (data baru format int array). |
| CSS/JS lama masih muncul | Naikkan `ASSET_VERSION` di `.env` + rebuild. |
| GA tidak muncul di laporan | Pastikan `GA_MEASUREMENT_ID` terisi & container di-recreate (`docker compose up -d`), lalu cek konsol browser: tidak boleh ada error CSP. |
| Port bentrok | Ganti `PORT` di `.env`/compose. |
| Bank soal error | `node scripts/validate_bank.js` untuk melihat detail duplikat/karakter. |

---

## Lisensi

[MIT](LICENSE) © 2026 imhcode
