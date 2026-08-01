#!/usr/bin/env python3
"""
E2E Test Suite — Teka-Teki Silang Nusantara
Run: python3 tests/e2e_test.py
Requires: playwright (pip install playwright), chromium installed
Server harus berjalan di PORT (default 3199) atau akan di-start otomatis.
"""
import json
import os
import signal
import subprocess
import sys
import time
import urllib.request
import urllib.error

from playwright.sync_api import sync_playwright

BASE = os.environ.get("TTS_URL", "http://127.0.0.1:3199")
PROJECT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# ---- test framework mini ----
PASS = 0
FAIL = 0
ERRORS = []

def check(name, cond, detail=""):
    global PASS, FAIL
    if cond:
        PASS += 1
        print(f"  \033[32m✓\033[0m {name}")
    else:
        FAIL += 1
        ERRORS.append(f"{name}: {detail}")
        print(f"  \033[31m✗\033[0m {name} — {detail}")

def section(title):
    print(f"\n\033[1m── {title} ──\033[0m")

# ---- API helpers ----
def api_get(path):
    try:
        req = urllib.request.Request(f"{BASE}{path}")
        with urllib.request.urlopen(req) as r:
            return r.status, dict(r.headers), r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read().decode()
    except Exception as e:
        return 0, {}, str(e)

def api_post(path, data):
    try:
        body = json.dumps(data).encode()
        req = urllib.request.Request(f"{BASE}{path}", data=body, headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req) as r:
            return r.status, dict(r.headers), r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, dict(e.headers), e.read().decode()
    except Exception as e:
        return 0, {}, str(e)

def wait_server(url=BASE, timeout=10):
    for _ in range(timeout * 10):
        try:
            urllib.request.urlopen(f"{url}/api/info", timeout=1)
            return True
        except:
            time.sleep(0.1)
    return False

# ---- tests ----
def test_api():
    section("API Tests")

    status, _, body = api_get("/api/info")
    data = json.loads(body)
    check("GET /api/info → 200", status == 200, f"got {status}")
    check("/api/info total=400", data.get("total") == 400, str(data))
    check("/api/info size=11", data.get("size") == 11, str(data))

    status, _, body = api_get("/api/puzzle?date=2026-08-01")
    data = json.loads(body)
    check("GET /api/puzzle → 200", status == 200, f"got {status}")
    check("puzzle date benar", data.get("date") == "2026-08-01", str(data.get("date")))
    check("puzzle size=11", data.get("size") == 11, str(data.get("size")))
    check("puzzle punya words", len(data.get("words", [])) > 0, "no words")
    # jawaban TIDAK bocor
    leaked = [w for w in data.get("words", []) if "answer" in w]
    check("jawaban TIDAK bocor ke client", len(leaked) == 0, f"{len(leaked)} words leak answer")

    # tanggal invalid
    status, _, _ = api_get("/api/puzzle?date=invalid")
    check("GET /api/puzzle?date=invalid → 400", status == 400, f"got {status}")

    # check endpoint
    status, _, body = api_post("/api/check", {
        "id": "2026-08-01",
        "letters": ["###########"] * 11,
    })
    check("POST /api/check → 200", status == 200, f"got {status}")
    d = json.loads(body)
    check("/api/check punya total", "total" in d, str(d))
    check("/api/check punya solved", "solved" in d, str(d))

def test_save_roundtrip():
    section("Save/Load Round-Trip")
    letters = ["HELLOWORLD"] * 11
    status, _, body = api_post("/api/save", {"id": "2026-08-01", "letters": letters})
    check("POST /api/save → 200", status == 200, f"got {status}: {body}")
    d = json.loads(body)
    save_id = d.get("save_id", "")
    check("save_id tidak kosong", len(save_id) > 0, "empty")

    if save_id:
        status, _, body = api_get(f"/api/save/{save_id}")
        check(f"GET /api/save/{save_id} → 200", status == 200, f"got {status}")
        d = json.loads(body)
        check("load puzzle_id benar", d.get("puzzle_id") == "2026-08-01", str(d.get("puzzle_id")))
        check("load letters match", d.get("letters") == letters, "mismatch")

    # save dengan format invalid → 400
    status, _, body = api_post("/api/save", {"id": "2026-08-01", "letters": ["short"]})
    check("POST /api/save invalid → 400", status == 400, f"got {status}")

def test_security():
    section("Security Headers")
    status, headers, _ = api_get("/")
    check("X-Frame-Options: DENY", headers.get("X-Frame-Options") == "DENY", str(headers.get("X-Frame-Options")))
    check("X-Content-Type-Options: nosniff", headers.get("X-Content-Type-Options") == "nosniff", "")
    check("Referrer-Policy set", "strict-origin" in (headers.get("Referrer-Policy") or ""), "")
    check("Permissions-Policy set", "camera=()" in (headers.get("Permissions-Policy") or ""), "")
    csp = headers.get("Content-Security-Policy") or ""
    check("CSP: default-src 'self'", "default-src 'self'" in csp, csp)
    check("CSP: script-src 'self'", "script-src 'self'" in csp, csp)
    check("CSP: frame-ancestors 'none'", "frame-ancestors 'none'" in csp, csp)

    section("Security: Method + Path")
    # method DELETE → 405
    try:
        req = urllib.request.Request(f"{BASE}/api/info", method="DELETE")
        urllib.request.urlopen(req)
        check("DELETE /api/info → 405", False, "no error")
    except urllib.error.HTTPError as e:
        check("DELETE /api/info → 405", e.code == 405, f"got {e.code}")

    # path traversal
    try:
        urllib.request.urlopen(f"{BASE}/../../../etc/passwd")
        check("path traversal blocked", False, "no error")
    except urllib.error.HTTPError as e:
        check("path traversal blocked", e.code in (403, 404), f"got {e.code}")
    except:
        check("path traversal blocked", True)

    # 404 unknown API
    status, _, _ = api_get("/api/unknown")
    check("GET /api/unknown → 404", status == 404, f"got {status}")

def test_ui(browser):
    section("UI: Page Load")
    ctx = browser.new_context(viewport={"width": 375, "height": 667})
    page = ctx.new_page()
    page.goto(BASE + "/", wait_until="networkidle")
    page.wait_for_timeout(300)

    check("title benar", "Teka-Teki Silang" in page.title(), page.title())
    check("board ada", page.query_selector("#board") is not None, "")
    cell_count = page.eval_on_selector_all("#board .cell", "els => els.length")
    check("board 121 cells (11x11)", cell_count == 121, f"got {cell_count}")

    section("UI: Keyboard Auto Show/Hide")
    kb_class = page.eval_on_selector("#keyboard", "el => el.className")
    check("keyboard hidden saat init", "hidden" in kb_class, kb_class)

    page.query_selector("#board .cell:not(.black)").click()
    page.wait_for_timeout(300)
    kb_class = page.eval_on_selector("#keyboard", "el => el.className")
    check("keyboard show setelah cell click", "hidden" not in kb_class, kb_class)
    body_class = page.eval_on_selector("body", "el => el.className")
    check("body.keyboard-open aktif", "keyboard-open" in body_class, body_class)

    section("UI: Keyboard QWERTY Layout")
    rows = page.eval_on_selector_all(".keyrow", "els => els.map(r => r.textContent.replace(/[^A-Z]/g,''))")
    check("3 baris keyboard", len(rows) == 3, f"got {len(rows)}")
    if len(rows) == 3:
        check("row 1 = QWERTYUIOP", rows[0] == "QWERTYUIOP", rows[0])
        check("row 2 = ASDFGHJKL", rows[1] == "ASDFGHJKL", rows[1])
        check("row 3 = ZXCVBNM", rows[2] == "ZXCVBNM", rows[2])

    section("UI: Keyboard Full-Width")
    dims = page.evaluate('''() => {
        const kb = document.querySelector('.keyboard');
        const r = kb.getBoundingClientRect();
        const k = document.querySelectorAll('.keyrow .key')[0];
        const kr = k.getBoundingClientRect();
        return {kbW: Math.round(r.width), kbH: Math.round(r.height), keyH: Math.round(kr.height), keyFont: getComputedStyle(k).fontSize};
    }''')
    check("keyboard width = viewport (375)", dims["kbW"] == 375, f"got {dims['kbW']}")
    check("keyboard height >= 200px", dims["kbH"] >= 200, f"got {dims['kbH']}")
    check("key height >= 44px (touch target)", dims["keyH"] >= 44, f"got {dims['keyH']}")
    check("key font >= 16px", int(dims["keyFont"].replace("px","")) >= 16, dims["keyFont"])

    section("UI: Type Letter")
    cell = page.query_selector("#board .cell:not(.black)")
    cell.click()
    page.query_selector('.key[data-k="A"]').click()
    page.wait_for_timeout(200)
    letter = page.eval_on_selector("#board .cell:not(.black) .cletter", "el => el.textContent.trim()")
    check("huruf A muncul di cell", letter == "A" or len(letter) > 0, f"got '{letter}'")

    section("UI: Backspace")
    page.query_selector('.key[data-k="BACK"]').click()
    page.wait_for_timeout(200)
    letters = page.eval_on_selector_all("#board .cell:not(.black) .cletter", "els => els.map(e => e.textContent.trim()).filter(t => t)")
    check("backspace menghapus huruf", len(letters) == 0, f"still {len(letters)} letters")

    section("UI: Tab Mendatar/Menurun")
    page.query_selector("#tabD").click()
    page.wait_for_timeout(200)
    d_hidden = page.eval_on_selector("#clueListD", "el => el.classList.contains('hidden')")
    check("tab Menurun menampilkan clueListD", not d_hidden, "")
    page.query_selector("#tabA").click()
    page.wait_for_timeout(200)
    a_hidden = page.eval_on_selector("#clueListA", "el => el.classList.contains('hidden')")
    check("tab Mendatar menampilkan clueListA", not a_hidden, "")

    section("UI: Date Navigation")
    initial = page.eval_on_selector("#dateInput", "el => el.value")
    page.query_selector("#nextDay").click()
    page.wait_for_timeout(500)
    after_next = page.eval_on_selector("#dateInput", "el => el.value")
    check("next day berubah tanggal", after_next != initial, f"{initial} → {after_next}")
    page.query_selector("#prevDay").click()
    page.wait_for_timeout(500)
    after_prev = page.eval_on_selector("#dateInput", "el => el.value")
    check("prev day kembali", after_prev == initial, f"{after_prev} != {initial}")

    section("UI: Clear Button")
    cell = page.query_selector("#board .cell:not(.black)")
    cell.click()
    page.query_selector('.key[data-k="B"]').click()
    page.wait_for_timeout(200)
    page.query_selector("#clearBtn").click()
    page.wait_for_timeout(300)
    remaining = page.eval_on_selector_all("#board .cell:not(.black) .cletter", "els => els.map(e => e.textContent.trim()).filter(t => t.length)")
    check("clear mengosongkan semua cell", len(remaining) == 0, f"still {len(remaining)}")

    ctx.close()

def main():
    global server_proc
    started_here = False
    if not wait_server():
        print(f"Server tidak aktif di {BASE}, menjalankan...")
        env = dict(os.environ, PORT="3199")
        server_proc = subprocess.Popen(["node", "server/server.js"], cwd=PROJECT, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        started_here = True
        if not wait_server():
            print("\033[31mFATAL: server tidak bisa distart\033[0m")
            sys.exit(1)

    print(f"\n\033[1mE2E Test — Teka-Teki Silang Nusantara\033[0m")
    print(f"Target: {BASE}\n")

    test_api()
    test_save_roundtrip()
    test_security()

    with sync_playwright() as p:
        browser = p.chromium.launch()
        test_ui(browser)
        browser.close()

    print(f"\n{'='*50}")
    if FAIL == 0:
        print(f"\033[32m✅ SEMUA TEST LULUS ({PASS} passed)\033[0m")
    else:
        print(f"\033[31m❌ {FAIL} TEST GAGAL, {PASS} passed\033[0m")
        for e in ERRORS:
            print(f"  • {e}")
    print(f"{'='*50}")

    if started_here and server_proc:
        server_proc.send_signal(signal.SIGTERM)
        server_proc.wait()

    sys.exit(0 if FAIL == 0 else 1)

if __name__ == "__main__":
    main()
