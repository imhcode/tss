# ============================================================
# TEKA-TEKI SILANG NUSANTARA — image build
# Puzzle 1 tahun di-generate SAAT BUILD → data/puzzles.json
# (berisi jawaban, hanya ada di dalam image/server — tidak pernah
#  dikirim ke browser)
# ============================================================
FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=3000 \
    TZ=Asia/Jakarta \
    DATA_DIR=/app/data

WORKDIR /app

# Server + engine + bank soal
COPY server/ server/
# Script build (generate database puzzle)
COPY scripts/ scripts/

# Generate database 400 puzzle saat build
RUN node scripts/make_puzzles.js 400 && \
    node -e "const fs=require('fs');const p=JSON.parse(fs.readFileSync('data/puzzles.json','utf8'));fs.writeFileSync('data/meta.json',JSON.stringify({start:'2026-08-01',cycle:p.length,size:11,bank:require('./server/bank.js').length,generator:'scripts/make_puzzles.js'},null,2))" && \
    ls -la data/

# Frontend
COPY public/ public/

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/info >/dev/null 2>&1 || exit 1

CMD ["node", "server/server.js"]
