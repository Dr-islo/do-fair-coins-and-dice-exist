"""Do Fair Coins and Dice Exist? - coin and die simulator.

Run:  python3 app.py      (then use the page that opens in your browser)
Stop: press Ctrl+C in this window.
Needs Python 3.8 or newer. Nothing else to install; works without internet.
"""
import json
import re
import sys
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import library
import stats

WEB = Path(__file__).with_name("web").resolve()
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
         ".css": "text/css; charset=utf-8", ".woff2": "font/woff2", ".jpg": "image/jpeg", ".txt": "text/plain; charset=utf-8"}
MAX_TRIALS = 1_000_000                             # an Excel or CSV sheet holds about this many rows
MAX_AT_ONCE = 100
PORT = 8301


def whole(value, low, high, name):
    text = str(value).strip()
    if not re.fullmatch(r"\d{1,15}", text):
        raise ValueError(f"{name} must be a whole number.")
    number = int(text)
    if not low <= number <= high:
        raise ValueError(f"{name} must be between {low:,} and {high:,}.")
    return number


def common(data):
    obj, bias = data.get("object"), data.get("bias")
    if obj not in stats.OUTCOMES:
        raise ValueError("Choose the coin or the die.")
    stats.weights(obj, bias)                       # raises ValueError if not valid
    return obj, bias, json.dumps(bias) if bias else None


def side_of(obj, value, name):
    if value in (None, ""):
        return None
    if str(value) not in stats.OUTCOMES[obj]:
        raise ValueError(f"{name} is not a side of the {obj}.")
    return str(value)


# ---------- what each button does ----------
def throw(data):
    """Draw one result per coin or die from the operating system's random source.

    The side that was facing the user is saved next to the result, but it is never passed to
    draw(), so turning the coin or die first cannot change the odds.
    """
    obj, bias, saved = common(data)
    count = whole(data.get("count", 1), 1, MAX_AT_ONCE, "The number at once")
    results = stats.draw(obj, count, None, bias)
    start = side_of(obj, data.get("start"), "The starting side") if count == 1 else None
    library.insert_all("runs", [dict(kind="single", object=obj, n=1, results=r, seed=None, bias=saved, start=start)
                                for r in results])
    return {"results": results}


def simulate(data):
    obj, bias, saved = common(data)
    n = whole(data.get("n"), 1, MAX_TRIALS, "Number of times")
    seed = None if data.get("seed") is None else whole(data["seed"], 0, 10 ** 9, "Seed")
    results = stats.draw(obj, n, seed, bias)
    run = library.insert("runs", kind="run", object=obj, n=n, results=results, bias=saved,
                         seed=None if seed is None else str(seed), counts=library.tally(obj, results))
    return {"id": run}


def real(data):
    obj, _, _ = common({"object": data.get("object")})
    result = str(data.get("result"))
    if result not in stats.OUTCOMES[obj]:
        raise ValueError("That is not a possible result.")
    try:
        height = float(data.get("height"))
    except (TypeError, ValueError):
        raise ValueError("Enter the drop height in cm first.")
    if not 0 < height <= 500:
        raise ValueError("Drop height must be between 0 and 500 cm.")
    return {"id": library.insert("real_trials", object=obj, result=result, height_cm=height,
                                 start=side_of(obj, data.get("start"), "The side up before"),
                                 thrower=str(data.get("thrower") or "").strip()[:60])}


def errors(data):
    obj, bias, saved = common(data)
    n = whole(data.get("n"), 10, 2000, "Trials per experiment")
    repeats = whole(data.get("repeats"), 100, 10_000, "Number of experiments")
    seed = whole(data.get("seed"), 0, 10 ** 9, "Seed")
    if n * repeats > 5_000_000:
        raise ValueError("That is too many throws. Use fewer trials or fewer experiments.")
    summary = stats.error_rates(obj, n, repeats, seed, alpha_of(data), bias)
    library.insert("error_checks", object=obj, bias=saved, seed=str(seed), summary=json.dumps(summary))
    return summary


def delete(data):
    table = {"run": "runs", "real": "real_trials", "check": "error_checks"}[data.get("what")]
    library.query(f"DELETE FROM {table} WHERE id=?", (int(data["id"]),))
    return {"ok": True}


def archive(_):
    return {"name": library.archive()}


def alpha_of(data):
    alpha = float(data.get("alpha", 0.05))
    if alpha not in stats.Z:
        raise ValueError("Choose a significance level of 0.10, 0.05 or 0.01.")
    return alpha


def analysis(q):
    obj, _, _ = common(q)
    alpha = alpha_of(q)
    out = {"simulated": stats.analyse(obj, library.results_of(q["source"], obj), alpha),
           "real": stats.analyse(obj, library.results_of("real", obj), alpha)}
    for key, source in (("simulated", q["source"]), ("real", "real")):
        out[key]["same_side"] = stats.same_side(obj, library.start_pairs(source, obj))
    rows = library.query("SELECT result, height_cm FROM real_trials WHERE object=? ORDER BY id", (obj,))
    out["height"] = stats.height_relation(obj, [r["result"] for r in rows], [r["height_cm"] for r in rows])
    return out


ACTIONS = {"/api/throw": throw, "/api/simulate": simulate, "/api/real": real,
           "/api/errors": errors, "/api/delete": delete, "/api/archive": archive}


class Handler(BaseHTTPRequestHandler):
    def reply(self, body, kind="application/json", status=200, filename=None):
        if not isinstance(body, bytes):
            body = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if filename:
            self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.end_headers()
        self.wfile.write(body)

    def from_this_computer(self):
        """Only answer pages opened from this app, not other websites."""
        ok = self.headers.get("Host", "").split(":")[0] in ("127.0.0.1", "localhost")
        if not ok:
            self.reply({"error": "Not allowed"}, status=403)
        return ok

    def do_GET(self):
        if not self.from_this_computer():
            return
        url = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        try:
            if url.path == "/api/library":
                self.reply(library.overview())
            elif url.path == "/api/analysis":
                self.reply(analysis(q))
            elif url.path == "/api/export.xlsx":
                self.reply(library.to_xlsx(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                           filename="coin-die-library.xlsx")
            elif url.path == "/api/export.csv":
                common(q)
                name = q["source"] if q["source"] in ("real", "singles") else f"run-{int(q['source'])}"
                self.reply(library.to_csv(q["source"], q["object"]), "text/csv", filename=f"{q['object']}-{name}.csv")
            else:
                path = (WEB / (url.path.lstrip("/") or "index.html")).resolve()
                if WEB in path.parents and path.is_file():
                    self.reply(path.read_bytes(), TYPES.get(path.suffix, "application/octet-stream"))
                else:
                    self.reply({"error": "Not found"}, status=404)
        except (ValueError, KeyError) as e:
            self.reply({"error": str(e)}, status=400)

    def do_POST(self):
        if not self.from_this_computer():
            return
        action = ACTIONS.get(urlparse(self.path).path)
        if not action or self.headers.get("Content-Type") != "application/json":
            return self.reply({"error": "Not found"}, status=404)
        try:
            self.reply(action(json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))))))
        except (ValueError, KeyError, TypeError, AttributeError) as e:
            self.reply({"error": str(e)}, status=400)

    def log_message(self, *args):
        pass


def main():
    for port in range(PORT, PORT + 20):
        try:
            server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
            break
        except OSError:
            continue
    else:
        sys.exit("No free port found. Close other copies of this app and try again.")
    address = f"http://127.0.0.1:{port}"
    print(f"Simulator running at {address}\nLibrary file: {library.DB}\nPress Ctrl+C to stop.")
    if "--no-browser" not in sys.argv:
        threading.Timer(0.5, webbrowser.open, [address]).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped. Your library is saved.")


if __name__ == "__main__":
    main()
