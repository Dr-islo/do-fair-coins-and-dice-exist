# Do Fair Coins and Dice Exist?

A small study of whether real coins and dice behave as probability theory predicts. The simulator tosses a
3D coin or die, records real trials beside simulated ones, and tests both for fairness.

## Start
1. Download or clone this repository and open a terminal in its folder.
2. Run `python3 app.py`. Your browser opens the simulator.
3. Press Ctrl+C in Terminal to stop. Everything stays saved.

Needs Python 3.8 or newer. No extra packages and no internet needed.

## What is where
| File | Job |
|---|---|
| `app.py` | Starts the program and answers each button |
| `stats.py` | Random draws, binomial and chi-square tests, confidence intervals, error rates |
| `library.py` | Saves everything and writes the Excel and CSV files |
| `library.db` | Your saved results (created on first run) |
| `web/` | The page, the 3D models and the charts |

To start again with an empty library, stop the program and move `library.db` somewhere else.

## Using the 3D view
- **Rain:** set "Coins at once" (or "Dice at once") from 2 to 100. They fall at different moments over about
  two seconds, and every one is drawn and saved separately.
- **Rotate:** when nothing is falling, drag the coin or die to see every side. Scroll to zoom. After a rain,
  dragging moves the view around all of them.
- **Sides:** "Government of Pakistan" is Heads (H). "One Pice 1948" is Tails (T).

## How it works
- **Python chooses every result** with its `random` module. The 3D fall is worked out by a physics
  engine, then the model is turned so that Python's result lands on top. The animation does not affect
  the probabilities.
- **Seed:** the same seed, number of trials and fairness setting always repeat the same run. Each single
  throw gets its own new seed, saved with it.
- **Coin test:** exact two-sided binomial test of H0: P(heads) = 0.5.
- **Die test:** chi-square goodness of fit with 5 degrees of freedom, H0: every face has probability 1/6.
- **Confidence intervals:** estimate ± z × standard error. For P(heads) the standard error is
  sqrt(p(1 - p)/n); for the mean face it is s/sqrt(n).
- **Simulated throws are not physical trials.** Real tosses and throws are recorded
  separately in the Real trials tab.
- This program was written with the help of an AI tool (Claude).

Coin photos: 1948 Pakistani one pice coin (`web/img/`).
3D engine: three.js. Physics: cannon-es. Font: Archivo. Licences are in `web/vendor/LICENSES.txt`.
