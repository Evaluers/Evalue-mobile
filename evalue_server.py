"""
Evalue Dashboard Server
-----------------------
A zero-dependency (Python standard library only) web server that turns the
Evalue CLI finance tracker into a visual dashboard.

It reads and writes the SAME Evalue.json file the CLI uses, so both stay in
sync. Run it, then open http://localhost:8000 in your browser.

    python3 evalue_server.py

Endpoints
    GET  /                  -> dashboard (HTML) with data pre-injected
    GET  /api/data          -> full JSON state
    POST /api/expense       -> {date, category, amount}            (add)
    POST /api/expense/delete-> {date, category, index}             (remove)
    POST /api/allotment     -> {month, Food, Travel, Extra}        (set budget)
"""

import json
import os
import re
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_FILE = os.path.join(BASE_DIR, "Evalue.json")
HTML_FILE = os.path.join(BASE_DIR, "dashboard.html")
CATEGORIES = ("Food", "Travel", "Extra")
DATE_RE = re.compile(r"^\d{2}/\d{2}/\d{4}$")


# --------------------------------------------------------------------------- #
# Data access (mirrors the structure the CLI writes)
# --------------------------------------------------------------------------- #
def load_data():
    """Read fresh from disk every time so we never clobber CLI edits."""
    if not os.path.exists(DATA_FILE):
        return {"data_by_date": {}, "monthly_allotment": {}, "saved_section": {}}
    with open(DATA_FILE, "r") as f:
        d = json.load(f)
    d.setdefault("data_by_date", {})
    d.setdefault("monthly_allotment", {})
    d.setdefault("saved_section", {})
    return d


def save_data(d):
    with open(DATA_FILE, "w") as f:
        json.dump(d, f)


def valid_date(date_str):
    if not DATE_RE.match(date_str or ""):
        return False
    try:
        datetime.strptime(date_str, "%d/%m/%Y")
        return True
    except ValueError:
        return False


# --------------------------------------------------------------------------- #
# Mutations
# --------------------------------------------------------------------------- #
def add_expense(date, category, amount):
    if not valid_date(date):
        raise ValueError("Date must be DD/MM/YYYY and a real calendar date.")
    if category not in CATEGORIES:
        raise ValueError(f"Category must be one of {CATEGORIES}.")
    amount = float(amount)
    if amount <= 0:
        raise ValueError("Amount must be greater than zero.")

    d = load_data()
    day = d["data_by_date"].setdefault(date, {c: [] for c in CATEGORIES})
    for c in CATEGORIES:
        day.setdefault(c, [])
    day[category].append(amount)
    save_data(d)
    return d


def delete_expense(date, category, index):
    d = load_data()
    if date not in d["data_by_date"]:
        raise ValueError("That date has no entries.")
    bucket = d["data_by_date"][date].get(category, [])
    if not (0 <= index < len(bucket)):
        raise ValueError("Index out of range.")
    bucket.pop(index)
    save_data(d)
    return d


def set_allotment(month, food, travel, extra):
    if not re.match(r"^\d{2}/\d{4}$", month or ""):
        raise ValueError("Month must be MM/YYYY.")
    d = load_data()
    d["monthly_allotment"][month] = {
        "Food": int(food),
        "Travel": int(travel),
        "Extra": int(extra),
    }
    save_data(d)
    return d


# --------------------------------------------------------------------------- #
# HTTP handler
# --------------------------------------------------------------------------- #
class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):  # quieter console
        pass

    def _send_json(self, payload, status=200):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_body(self):
        length = int(self.headers.get("Content-Length", 0))
        raw = self.rfile.read(length) if length else b"{}"
        return json.loads(raw or b"{}")

    # ---- GET ------------------------------------------------------------- #
    def do_GET(self):
        if self.path in ("/", "/index.html"):
            return self._serve_dashboard()
        if self.path == "/api/data":
            return self._send_json(load_data())
        self._send_json({"error": "Not found"}, status=404)

    def _serve_dashboard(self):
        try:
            with open(HTML_FILE, "r") as f:
                html = f.read()
        except FileNotFoundError:
            self.send_response(500)
            self.end_headers()
            self.wfile.write(b"dashboard.html not found next to evalue_server.py")
            return
        # Pre-inject current data so the page renders instantly (no fetch race).
        inject = "<script>window.__EVALUE_DATA__ = %s;</script>" % json.dumps(load_data())
        html = html.replace("</head>", inject + "\n</head>", 1)
        body = html.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    # ---- POST ------------------------------------------------------------ #
    def do_POST(self):
        try:
            body = self._read_body()
            if self.path == "/api/expense":
                d = add_expense(body.get("date"), body.get("category"), body.get("amount"))
            elif self.path == "/api/expense/delete":
                d = delete_expense(body.get("date"), body.get("category"), int(body.get("index")))
            elif self.path == "/api/allotment":
                d = set_allotment(body.get("month"), body.get("Food"),
                                  body.get("Travel"), body.get("Extra"))
            else:
                return self._send_json({"error": "Not found"}, status=404)
            self._send_json({"ok": True, "data": d})
        except (ValueError, KeyError, TypeError) as e:
            self._send_json({"ok": False, "error": str(e)}, status=400)


def main(port=8000):
    server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print("\n  Evalue Dashboard running")
    print(f"  -> open http://localhost:{port} in your browser")
    print(f"  -> data file: {DATA_FILE}")
    print("  (Ctrl+C to stop)\n")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n  Stopped. See you soon, Deepaansh!")
        server.shutdown()


if __name__ == "__main__":
    import sys
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    main(port)
