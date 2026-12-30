"""Statistics for the fair coin / fair die project (standard library only)."""
import math
import random

OUTCOMES = {"coin": ["H", "T"], "die": ["1", "2", "3", "4", "5", "6"]}
# Chi-square critical values for 5 degrees of freedom
CHI2_CRITICAL_DF5 = {0.10: 9.236, 0.05: 11.070, 0.01: 15.086}
Z = {0.10: 1.645, 0.05: 1.960, 0.01: 2.576}


# ---------- drawing random results ----------
def weights(obj, bias=None):
    """Probability of each outcome. No bias means a fair coin or die.

    bias = {"side": "H", "p": 0.6}: that side gets probability p and
    the other sides share what is left equally.
    """
    sides = OUTCOMES[obj]
    if not bias:
        return [1 / len(sides)] * len(sides)
    side, p = str(bias["side"]), float(bias["p"])
    if side not in sides or not 0 < p < 1:
        raise ValueError("The biased probability must be between 0 and 1.")
    rest = (1 - p) / (len(sides) - 1)
    return [p if s == side else rest for s in sides]


def draw(obj, n, seed=None, bias=None):
    """n independent results as a string, e.g. 'HTTH' or '3616'.

    seed=None  uses the operating system's random source, which cannot be predicted or repeated.
    seed=301   uses a repeatable generator, so anyone can reproduce the run.
    """
    rng = random.SystemRandom() if seed is None else random.Random(seed)
    return "".join(rng.choices(OUTCOMES[obj], weights=weights(obj, bias), k=n))


# ---------- binomial test for the coin ----------
def binom_pmf(k, n, p):
    log_c = math.lgamma(n + 1) - math.lgamma(k + 1) - math.lgamma(n - k + 1)
    return math.exp(log_c + k * math.log(p) + (n - k) * math.log(1 - p))


def _near(n, p):
    """Counts within 12 standard deviations of the mean. The rest add nothing measurable."""
    mean, reach = n * p, 12 * math.sqrt(n * p * (1 - p)) + 12
    return max(0, int(mean - reach)), min(n, int(mean + reach))


def binom_test(k, n, p=0.5):
    """Exact two-sided p-value for H0: P(success) = p.

    Adds the probability of every count that is no more likely than the one observed.
    """
    low, high = _near(n, p)
    if not low <= k <= high:
        return 0.0
    limit = binom_pmf(k, n, p) * (1 + 1e-7)
    return min(1.0, math.fsum(q for q in (binom_pmf(i, n, p) for i in range(low, high + 1)) if q <= limit))


def binom_critical(n, alpha):
    """Largest c such that heads <= c or heads >= n - c rejects H0: p = 0.5 (-1: never)."""
    low, _ = _near(n, 0.5)
    total, c = 0.0, low - 1
    for i in range(low, n // 2 + 1):
        total += binom_pmf(i, n, 0.5)
        if 2 * total > alpha:
            break
        c = i
    return c


# ---------- are the results independent of each other? ----------
def runs_test(obj, results):
    """Wald-Wolfowitz runs test: do results switch as often as independent ones should?

    Coin: heads against tails. Die: low (1-3) against high (4-6).
    """
    if obj == "die":
        results = results.translate(str.maketrans("123456", "TTTHHH"))
    a, b = results.count("H"), results.count("T")
    n = a + b
    if a < 10 or b < 10:
        return None                                # the normal approximation needs more data
    runs = 1 + results.count("HT") + results.count("TH")
    mean = 2 * a * b / n + 1
    var = (mean - 1) * (mean - 2) / (n - 1)
    z = (runs - mean) / math.sqrt(var)
    return {"runs": runs, "expected": mean, "z": z, "p_value": math.erfc(abs(z) / math.sqrt(2))}


def same_side(obj, pairs):
    """Did the starting side come up more often than chance? pairs: [(start, result), ...]"""
    n = len(pairs)
    if n == 0:
        return None
    same, p = sum(s == r for s, r in pairs), 1 / len(OUTCOMES[obj])
    return {"n": n, "same": same, "expected": p, "p_value": binom_test(same, n, p)}


# ---------- chi-square test for the die ----------
def chi_square(counts):
    n = sum(counts)
    expected = n / len(counts)
    return sum((o - expected) ** 2 / expected for o in counts)


def chi2_p_df5(x):
    """P(chi-square with 5 degrees of freedom > x), closed form."""
    if x <= 0:
        return 1.0
    return math.erfc(math.sqrt(x / 2)) + \
        math.sqrt(2 * x / math.pi) * math.exp(-x / 2) * (1 + x / 3)


# ---------- summary of one data set ----------
def analyse(obj, results, alpha=0.05):
    sides, n = OUTCOMES[obj], len(results)
    counts = [results.count(s) for s in sides]
    out = {"object": obj, "n": n, "sides": sides, "counts": counts, "alpha": alpha}
    if n == 0:
        return out
    out["proportions"] = [c / n for c in counts]
    z = Z[alpha]
    if obj == "coin":
        p = counts[0] / n
        margin = z * math.sqrt(p * (1 - p) / n)
        enough = min(counts) >= 10               # needed for the normal approximation
        c = binom_critical(n, alpha)
        out.update(test="Exact binomial test", statistic=counts[0],
                   critical=[c, n - c] if c >= 0 else None,
                   p_value=binom_test(counts[0], n),
                   ci=[max(0, p - margin), min(1, p + margin)] if enough else None,
                   ci_of="P(heads)", expected_value=0.5)
    else:
        values = [int(s) for s in sides]
        mean = sum(v * c for v, c in zip(values, counts)) / n
        var = sum(c * (v - mean) ** 2 for v, c in zip(values, counts)) / max(1, n - 1)
        margin = z * math.sqrt(var / n)
        x2 = chi_square(counts)
        out.update(test="Chi-square goodness-of-fit test", statistic=x2, df=5,
                   critical=CHI2_CRITICAL_DF5[alpha], p_value=chi2_p_df5(x2),
                   mean=mean, sd=math.sqrt(var), ci=[mean - margin, mean + margin] if n >= 30 else None,
                   ci_of="mean face", expected_value=3.5)
    out["reject"] = out["p_value"] < alpha
    out["runs"] = runs_test(obj, results)
    out["running"] = running(obj, results)
    return out


def running(obj, results, points=160):
    """Running share of heads (coin) or running mean (die), thinned for plotting."""
    n = len(results)
    marks = sorted({max(1, round(n ** (i / (points - 1)))) for i in range(points)} | {n})
    value = {"H": 1, "T": 0} if obj == "coin" else {s: int(s) for s in OUTCOMES["die"]}
    total, line, j = 0, [], 0
    for i, r in enumerate(results, 1):
        total += value[r]
        if i == marks[j]:
            line.append([i, total / i])
            j += 1
    return line


def height_relation(obj, results, heights):
    """Pearson r and least-squares line of result on drop height."""
    y = [int(r) if obj == "die" else int(r == "H") for r in results]
    n = len(y)
    if n < 3:
        return None
    mx, my = sum(heights) / n, sum(y) / n
    sxx = sum((x - mx) ** 2 for x in heights)
    syy = sum((v - my) ** 2 for v in y)
    if sxx == 0 or syy == 0:
        return None
    sxy = sum((x - mx) * (v - my) for x, v in zip(heights, y))
    slope = sxy / sxx
    r = sxy / math.sqrt(sxx * syy)
    return {"n": n, "r": r, "r2": r * r, "slope": slope, "intercept": my - slope * mx}


# ---------- Type I and Type II errors ----------
def error_rates(obj, n, repeats, seed, alpha, bias=None):
    """Repeat a whole n-trial experiment many times; count how often H0 is rejected."""
    rng = random.Random(seed)
    w, sides = weights(obj, bias), OUTCOMES[obj]
    truly_fair = max(w) - min(w) < 1e-9
    c = binom_critical(n, alpha) if obj == "coin" else None
    rejected = 0
    for _ in range(repeats):
        sample = rng.choices(sides, weights=w, k=n)
        if obj == "coin":
            h = sample.count("H")
            rejected += h <= c or h >= n - c
        else:
            rejected += chi_square([sample.count(s) for s in sides]) > CHI2_CRITICAL_DF5[alpha]
    out = {"n": n, "repeats": repeats, "alpha": alpha, "fair": truly_fair,
           "rejected": rejected, "rate": rejected / repeats}
    if obj == "coin":                    # the coin can also be checked by theory
        out["theory"] = math.fsum(binom_pmf(k, n, w[0]) for k in range(n + 1)
                                  if k <= c or k >= n - c)
    return out
