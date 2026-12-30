"""The library: every throw, simulation run and real trial, kept in library.db."""
import csv
import io
import json
import sqlite3
import zipfile
from datetime import datetime
from pathlib import Path
from xml.sax.saxutils import escape

import stats

DB = Path(__file__).with_name("library.db")
SCHEMA = """
CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, object TEXT,
    n INTEGER, results TEXT, seed TEXT, bias TEXT, made TEXT);
CREATE TABLE IF NOT EXISTS real_trials(id INTEGER PRIMARY KEY AUTOINCREMENT, object TEXT,
    result TEXT, height_cm REAL, thrower TEXT, made TEXT);
CREATE TABLE IF NOT EXISTS error_checks(id INTEGER PRIMARY KEY AUTOINCREMENT, object TEXT,
    bias TEXT, seed TEXT, summary TEXT, made TEXT);
"""
# Columns added in version 3. Older libraries are upgraded when they are opened.
NEW_COLUMNS = [("runs", "start"), ("runs", "counts"), ("real_trials", "start")]
_ready = set()


def prepare(db):
    db.executescript(SCHEMA)
    for table, column in NEW_COLUMNS:
        if column not in [r["name"] for r in db.execute(f"PRAGMA table_info({table})")]:
            db.execute(f"ALTER TABLE {table} ADD COLUMN {column} TEXT")
    for r in db.execute("SELECT id, object, results FROM runs WHERE kind='run' AND counts IS NULL").fetchall():
        db.execute("UPDATE runs SET counts=? WHERE id=?", (tally(r["object"], r["results"]), r["id"]))
    db.commit()


def tally(obj, results):
    return json.dumps([results.count(s) for s in stats.OUTCOMES[obj]])


def connect():
    db = sqlite3.connect(DB, timeout=10)
    db.row_factory = sqlite3.Row
    if DB not in _ready or not DB.stat().st_size:
        prepare(db)
        _ready.add(DB)
    return db


def archive():
    """Put the current library aside under a dated name and start an empty one."""
    name = f"library-{datetime.now():%Y-%m-%d-%H%M%S}.db"
    DB.rename(DB.with_name(name))
    _ready.discard(DB)
    return name


def query(sql, args=()):
    db = connect()
    try:
        rows = [dict(r) for r in db.execute(sql, args)]
        db.commit()
        return rows
    finally:
        db.close()


def insert(table, **row):
    return insert_all(table, [row])


def insert_all(table, rows):
    """Save rows together and return the id of the last one."""
    made = datetime.now().isoformat(sep=" ", timespec="seconds")
    db = connect()
    try:
        for row in rows:
            row["made"] = made
            cur = db.execute(f"INSERT INTO {table}({','.join(row)}) VALUES({','.join('?' * len(row))})",
                             list(row.values()))
        db.commit()
        return cur.lastrowid
    finally:
        db.close()


def bias_text(raw):
    if not raw:
        return "fair"
    b = json.loads(raw)
    return f"biased: P({b['side']}) = {b['p']}"


def overview():
    out = {}
    for obj, sides in stats.OUTCOMES.items():
        singles = query("SELECT id, results AS result, seed, bias, start, made FROM runs "
                        "WHERE kind='single' AND object=? ORDER BY id DESC LIMIT 300", (obj,))
        total = query("SELECT COUNT(*) AS n FROM runs WHERE kind='single' AND object=?", (obj,))[0]["n"]
        fair = {r["results"]: r["n"] for r in query(
            "SELECT results, COUNT(*) AS n FROM runs WHERE kind='single' AND bias IS NULL AND object=? "
            "GROUP BY results", (obj,))}
        runs = query("SELECT id, n, counts, seed, bias, made FROM runs "
                     "WHERE kind='run' AND object=? ORDER BY id DESC", (obj,))
        for r in runs:
            r["counts"] = json.loads(r["counts"])
        real = query("SELECT * FROM real_trials WHERE object=? ORDER BY id DESC LIMIT 300", (obj,))
        seen = {r["result"]: r["n"] for r in query(
            "SELECT result, COUNT(*) AS n FROM real_trials WHERE object=? GROUP BY result", (obj,))}
        out[obj] = {"singles": singles, "single_total": total, "fair_counts": [fair.get(s, 0) for s in sides],
                    "fair_total": sum(fair.values()), "runs": runs, "real": real,
                    "real_total": sum(seen.values()), "real_counts": [seen.get(s, 0) for s in sides]}
    checks = query("SELECT * FROM error_checks ORDER BY id DESC LIMIT 50")
    for c in checks:
        c["summary"] = json.loads(c["summary"])
    out["checks"] = checks
    return out


def start_pairs(source, obj):
    """(side before, side after) for every throw where the starting side is known."""
    if source == "singles":
        rows = query("SELECT start, results AS result FROM runs WHERE kind='single' AND bias IS NULL "
                     "AND start IS NOT NULL AND object=?", (obj,))
    elif source == "real":
        rows = query("SELECT start, result FROM real_trials WHERE start IS NOT NULL AND object=?", (obj,))
    else:
        return []
    return [(r["start"], r["result"]) for r in rows]


def results_of(source, obj):
    """Results string for 'singles' (fair ones), 'real' or a run id."""
    if source == "singles":
        rows = query("SELECT results AS r FROM runs WHERE kind='single' AND bias IS NULL "
                     "AND object=? ORDER BY id", (obj,))
    elif source == "real":
        rows = query("SELECT result AS r FROM real_trials WHERE object=? ORDER BY id", (obj,))
    else:
        rows = query("SELECT results AS r FROM runs WHERE id=? AND object=?", (int(source), obj))
    return "".join(r["r"] for r in rows)


# ---------- exports ----------
MOST_ROWS = 100_000                                # longer runs are left out of Excel; their CSV has every trial


def source_text(seed):
    return "system random" if seed is None else f"seed {seed}"

def sheets():
    """Every sheet of the Excel file as (name, rows)."""
    summary = [["Data set", "Object", "Setting", "Randomness", "Trials", "H / 1", "T / 2", "3", "4", "5", "6",
                "Test", "Statistic", "p-value", "Decision at 0.05", "Saved"]]

    def add(name, obj, text, setting, seed, made):
        if not text:
            return
        a = stats.analyse(obj, text)
        counts = a["counts"] + [""] * (6 - len(a["counts"]))
        summary.append([name, obj, setting, seed, a["n"], *counts, a["test"], round(a["statistic"], 4),
                        round(a["p_value"], 6), "Reject H0" if a["reject"] else "Do not reject H0", made])

    for obj in stats.OUTCOMES:
        add("Real trials", obj, results_of("real", obj), "real object", "", "")
        add("Single throws", obj, results_of("singles", obj), "fair", "see Single throws", "")
    runs = query("SELECT * FROM runs WHERE kind='run' ORDER BY id")
    for r in runs:
        add(f"Run {r['id']}", r["object"], r["results"], bias_text(r["bias"]), source_text(r["seed"]), r["made"])

    book = [("Summary", summary)]
    book.append(("Real trials", [["Object", "Trial", "Side up before", "Result", "Drop height (cm)", "Thrown by", "Saved"]] + [
        [t["object"], i, cell(t["start"]), cell(t["result"]), t["height_cm"], t["thrower"], t["made"]]
        for obj in stats.OUTCOMES
        for i, t in enumerate(query("SELECT * FROM real_trials WHERE object=? ORDER BY id", (obj,)), 1)]))
    book.append(("Single throws", [["Object", "Throw", "Side facing before", "Result", "Setting", "Randomness", "Saved"]] + [
        [t["object"], i, cell(t["start"]), cell(t["results"]), bias_text(t["bias"]), source_text(t["seed"]), t["made"]]
        for obj in stats.OUTCOMES
        for i, t in enumerate(query("SELECT * FROM runs WHERE kind='single' AND object=? ORDER BY id", (obj,)), 1)]))
    checks = [["Object", "Setting", "Trials per experiment", "Experiments", "Alpha", "H0 rejected",
               "Rejection rate", "Meaning", "Seed", "Saved"]]
    for c in query("SELECT * FROM error_checks ORDER BY id"):
        s = json.loads(c["summary"])
        checks.append([c["object"], bias_text(c["bias"]), s["n"], s["repeats"], s["alpha"], s["rejected"], s["rate"],
                       "Type I error rate" if s["fair"] else "Power (Type II rate = 1 - this)", c["seed"], c["made"]])
    book.append(("Error rates", checks))
    for r in runs:
        if r["n"] > MOST_ROWS:
            continue
        book.append((f"Run {r['id']} {r['object']}",
                     [["Trial", "Result"]] + [[i, cell(x)] for i, x in enumerate(r["results"], 1)]))
    return book


def cell(result):
    return int(result) if result and result.isdigit() else result


def to_csv(source, obj):
    out = io.StringIO()
    w = csv.writer(out)
    if source == "real":
        w.writerow(["trial", "side_up_before", "result", "height_cm", "thrown_by", "saved"])
        for i, t in enumerate(query("SELECT * FROM real_trials WHERE object=? ORDER BY id", (obj,)), 1):
            who = t["thrower"]
            w.writerow([i, t["start"], t["result"], t["height_cm"], "'" + who if who[:1] in "=+-@" and who else who, t["made"]])
    elif source == "singles":
        w.writerow(["throw", "side_facing_before", "result", "setting", "randomness", "saved"])
        for i, t in enumerate(query("SELECT * FROM runs WHERE kind='single' AND object=? ORDER BY id", (obj,)), 1):
            w.writerow([i, t["start"], t["results"], bias_text(t["bias"]), source_text(t["seed"]), t["made"]])
    else:
        w.writerow(["trial", "result"])
        w.writerows(enumerate(results_of(source, obj), 1))
    return out.getvalue().encode("utf-8-sig")


def to_xlsx():
    """A plain .xlsx file, written directly so nothing extra has to be installed."""
    def col(i):
        return (col(i // 26 - 1) if i >= 26 else "") + chr(65 + i % 26)

    def sheet(rows):
        body = []
        for r, row in enumerate(rows, 1):
            cells = []
            for c, v in enumerate(row):
                ref, style = f"{col(c)}{r}", ' s="1"' if r == 1 else ""
                if v is None or v == "":
                    continue
                if isinstance(v, (int, float)):
                    cells.append(f'<c r="{ref}"{style}><v>{v}</v></c>')
                else:
                    cells.append(f'<c r="{ref}"{style} t="inlineStr"><is><t>{escape(str(v))}</t></is></c>')
            body.append(f'<row r="{r}">{"".join(cells)}</row>')
        widths = "".join(
            f'<col min="{i + 1}" max="{i + 1}" customWidth="1" '
            f'width="{min(34, 3 + max(len(str(row[i])) for row in rows[:200] if i < len(row)))}"/>'
            for i in range(len(rows[0])))
        return ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                f'<worksheet xmlns="{MAIN}"><sheetViews><sheetView workbookViewId="0">'
                '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
                f'<cols>{widths}</cols><sheetData>{"".join(body)}</sheetData></worksheet>')

    MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    PKG = "http://schemas.openxmlformats.org/package/2006"
    CT = "application/vnd.openxmlformats-officedocument.spreadsheetml"
    head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    book = sheets()
    k = range(1, len(book) + 1)
    files = {
        "[Content_Types].xml": f'{head}<Types xmlns="{PKG}/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            f'<Override PartName="/xl/workbook.xml" ContentType="{CT}.sheet.main+xml"/>'
            f'<Override PartName="/xl/styles.xml" ContentType="{CT}.styles+xml"/>'
            + "".join(f'<Override PartName="/xl/worksheets/sheet{i}.xml" ContentType="{CT}.worksheet+xml"/>' for i in k)
            + "</Types>",
        "_rels/.rels": f'{head}<Relationships xmlns="{PKG}/relationships">'
            f'<Relationship Id="rId1" Type="{REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>',
        "xl/workbook.xml": f'{head}<workbook xmlns="{MAIN}" xmlns:r="{REL}"><sheets>'
            + "".join(f'<sheet name="{escape(book[i - 1][0])}" sheetId="{i}" r:id="rId{i}"/>' for i in k)
            + "</sheets></workbook>",
        "xl/_rels/workbook.xml.rels": f'{head}<Relationships xmlns="{PKG}/relationships">'
            + "".join(f'<Relationship Id="rId{i}" Type="{REL}/worksheet" Target="worksheets/sheet{i}.xml"/>' for i in k)
            + f'<Relationship Id="rId{len(book) + 1}" Type="{REL}/styles" Target="styles.xml"/></Relationships>',
        "xl/styles.xml": f'{head}<styleSheet xmlns="{MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>'
            '<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
            '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
            '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
            '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>'
            '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    }
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name, text in files.items():
            z.writestr(name, text)
        for i in k:
            z.writestr(f"xl/worksheets/sheet{i}.xml", sheet(book[i - 1][1]))
    return out.getvalue()
