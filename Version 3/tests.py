"""Automatic checks. Run:  python3 tests.py   (uses a temporary library, never your own)"""
import io
import sqlite3
import tempfile
import unittest
import zipfile
from pathlib import Path

import app
import library
import stats


class Tests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        library.DB = Path(self.folder.name) / "library.db"

    def tearDown(self):
        self.folder.cleanup()

    # ----- statistics, against published or hand-worked values -----
    def test_binomial(self):
        self.assertAlmostEqual(stats.binom_test(9, 10), 22 / 1024)            # (1+10+10+1)/2^10
        self.assertAlmostEqual(stats.binom_test(5, 10), 1.0)
        self.assertEqual(stats.binom_critical(200, 0.05), 85)

    def test_chi_square(self):
        self.assertAlmostEqual(stats.chi_square([10, 20, 30, 20, 20, 20]), 10.0)
        for alpha, critical in stats.CHI2_CRITICAL_DF5.items():
            self.assertAlmostEqual(stats.chi2_p_df5(critical), alpha, places=4)

    def test_runs(self):
        r = stats.runs_test("coin", "HT" * 20)                                # switches every time
        self.assertEqual((r["runs"], r["expected"]), (40, 21))
        self.assertLess(r["p_value"], 0.001)
        self.assertIsNone(stats.runs_test("coin", "HHTT"))

    def test_runs_false_alarm_rate(self):
        hits = sum(stats.runs_test("coin", stats.draw("coin", 200, s))["p_value"] < 0.05 for s in range(2000))
        self.assertTrue(0.03 < hits / 2000 < 0.07, hits / 2000)

    # ----- randomness -----
    def test_seed_repeats(self):
        self.assertEqual(stats.draw("die", 500, 301), stats.draw("die", 500, 301))

    def test_system_random_is_fair_and_not_repeatable(self):
        a, b = stats.draw("die", 60_000), stats.draw("die", 60_000)
        self.assertNotEqual(a, b)
        self.assertGreater(stats.analyse("die", a + b)["p_value"], 1e-6)      # fails once in a million runs

    def test_starting_side_does_not_matter(self):
        for start in "HT":
            heads = sum(app.throw({"object": "coin", "start": start})["results"] == "H" for _ in range(1500))
            self.assertGreater(stats.binom_test(heads, 1500), 1e-6, f"starting on {start}")
        self.assertEqual(len(library.start_pairs("singles", "coin")), 3000)

    # ----- input checks -----
    def test_bad_input(self):
        for n in ("", "abc", "-5", "1.5", "1_000", 0, 1_000_001, "9" * 40):
            with self.assertRaises(ValueError, msg=n):
                app.simulate({"object": "coin", "n": n})
        for count in (0, 101):
            with self.assertRaises(ValueError):
                app.throw({"object": "die", "count": count})
        with self.assertRaises(ValueError):
            app.throw({"object": "coin", "bias": {"side": "H", "p": "nan"}})

    # ----- library -----
    def test_hundred_dice(self):
        self.assertEqual(len(app.throw({"object": "die", "count": 100})["results"]), 100)
        self.assertEqual(library.overview()["die"]["single_total"], 100)

    def test_old_library_is_upgraded(self):
        db = sqlite3.connect(library.DB)
        db.executescript(library.SCHEMA)
        db.execute("INSERT INTO runs(kind,object,n,results,seed) VALUES('run','coin',4,'HHHT','301')")
        db.execute("INSERT INTO runs(kind,object,n,results,seed) VALUES('single','coin',1,'T','7')")
        db.commit()
        db.close()
        coin = library.overview()["coin"]
        self.assertEqual((coin["runs"][0]["counts"], coin["single_total"]), ([3, 1], 1))

    def test_archive_starts_empty(self):
        app.throw({"object": "coin"})
        name = app.archive({})["name"]
        self.assertTrue(library.DB.with_name(name).exists())
        self.assertEqual(library.overview()["coin"]["single_total"], 0)

    def test_exports(self):
        app.simulate({"object": "die", "n": 50, "seed": 1})
        app.throw({"object": "coin", "count": 3})
        app.real({"object": "coin", "result": "H", "height": 30, "start": "T", "thrower": "=1+1"})
        with zipfile.ZipFile(io.BytesIO(library.to_xlsx())) as z:
            self.assertIsNone(z.testzip())
            self.assertIn("xl/workbook.xml", z.namelist())
        self.assertIn("'=1+1", library.to_csv("real", "coin").decode("utf-8-sig"))


if __name__ == "__main__":
    unittest.main()
