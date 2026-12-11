#!/usr/bin/env python3
"""Estimate each episode's difficulty (1 初級, 2 中級, 3 進階) for data/packs.json.

This is a program estimate, not a teacher's rating. It uses two things only:
  1. Who the show is made for: slow English for learners, natural English for learners,
     or a show made for native listeners (SHOW_BASE below).
  2. How common the episode's English is (counts less than the show: learner shows
     stay 初級–中級, shows for native listeners stay 中級–進階): the words each question teaches ("word")
     and the English wording of the questions, looked up in the wordfreq word-frequency
     list (https://github.com/rspeer/wordfreq). Rarer words push the level up one step,
     very common words push it down one step.

The result is stored as "lv" on each pack, so the site only reads a number and never
calls AI. Thresholds are fixed constants, so adding new episodes never changes the
level of older ones.

Usage:
  python3 scripts/difficulty.py data/packs.json            # add/refresh "lv" in place
  python3 scripts/difficulty.py data/packs.json --report   # also print level counts
build_packs.py calls add_levels() automatically, so the weekly packs get levels too.
"""
import json, re, sys, subprocess, pathlib

# 1 = slow / simple English for learners, 2 = natural English made for learners,
# 3 = shows made for native listeners. Unknown shows count as 2.
SHOW_BASE = {
    "bbcez": 1, "lt": 1, "ecubed": 1, "kayla": 1, "sbsle": 1, "voa": 1,
    "bbc6": 2, "aee": 2, "be": 2, "luke": 2, "lcm": 2, "aep": 2, "evie": 2, "bep": 2, "lucy": 2, "bpod": 2, "lewis": 2,
    "aussie": 2, "culips": 2, "bepod": 2, "cbe": 2, "dtbe": 2, "tbep": 2, "auexp": 2,
    "freak": 3, "hbrain": 3, "tal": 3, "tpi": 3, "sop": 3, "pai": 3, "happy": 3,
    "b1m": 3, "b2b": 3, "cv": 3, "hbric": 3, "indic": 3, "tda": 3, "detail": 3, "gabby": 3, "crime": 3, "nycnow": 3, "tif": 3, "lkh": 3,
    "swave": 3, "thru": 3, "cswitch": 3, "lifekit": 3, "upfirst": 3, "cthis": 3, "pchh": 3, "botd": 3, "pmoney": 3,
}

# Calibrated once on the 718 packs of 2026-12-07 and then frozen.
WORD_MEAN, WORD_SD = 0.92, 0.45   # mean rarity of the taught words (5 - Zipf, clipped 0..4)
TEXT_MEAN, TEXT_SD = 0.038, 0.024  # share of rare words (Zipf < 3.5) in the question text
STEP = 0.85                        # |combined z-score| above this moves the level one step
# The show counts more than the words (Erwin 2026-12-07: "BE 本身就不太進階"):
# shows made for learners stay 初級–中級, shows for native listeners stay 中級–進階.


def _wordfreq():
    try:
        from wordfreq import zipf_frequency, tokenize
    except ImportError:
        subprocess.run([sys.executable, "-m", "pip", "install", "--quiet", "wordfreq"], check=False)
        try:
            from wordfreq import zipf_frequency, tokenize
        except ImportError:
            return None
    return zipf_frequency, tokenize


def _words(tokenize, text):
    return [t for t in tokenize(text, "en") if re.fullmatch(r"[a-z][a-z']*", t)]


def scores(pack, wf):
    zf, tok = wf
    rar = []
    for q in pack.get("questions", []):
        w = re.split(r"[/(;]", str(q.get("word") or ""))[0].strip()
        ws = _words(tok, w)
        if not ws:
            continue
        z = zf(" ".join(ws), "en") if len(ws) > 1 else zf(ws[0], "en")
        if z == 0:  # phrase unknown as a whole: use its rarest word
            z = min(zf(x, "en") for x in ws)
        rar.append(min(4.0, max(0.0, 5.0 - z)))
    text = " ".join([pack.get("title", "")] + [q.get("q", "") + " " + " ".join(q.get("opts", []))
                                                for q in pack.get("questions", [])])
    toks = _words(tok, text)
    rare = sum(1 for t in toks if zf(t, "en") < 3.5) / max(1, len(toks))
    word = sum(rar) / len(rar) if rar else WORD_MEAN
    return word, rare


def level(pack, wf):
    word, rare = scores(pack, wf)
    v = (2 * (word - WORD_MEAN) / WORD_SD + (rare - TEXT_MEAN) / TEXT_SD) / 3
    base = SHOW_BASE.get(pack.get("show"), 2)
    lv = base + (1 if v > STEP else -1 if v < -STEP else 0)
    lv = min(lv, 2) if base < 3 else max(lv, 2)
    if base == 1:  # slow-speech shows stay 初級 (Erwin 2026-12-10: Listening Time 語速極慢)
        lv = 1
    return min(3, max(1, lv)), v


def add_levels(packs, previous=None):
    """Set p["lv"] on every pack. Returns False if wordfreq is unavailable
    (then levels are copied from `previous` {id: lv} where possible)."""
    wf = _wordfreq()
    if not wf:
        for p in packs:
            if previous and p["id"] in previous:
                p["lv"] = previous[p["id"]]
        print("DIFFICULTY: wordfreq not available; kept old levels, new packs have none")
        return False
    for p in packs:
        p["lv"] = level(p, wf)[0]
    return True


def main():
    path = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "data/packs.json")
    data = json.loads(path.read_text(encoding="utf-8"))
    add_levels(data["packs"])
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    c = {1: 0, 2: 0, 3: 0}
    for p in data["packs"]:
        c[p.get("lv", 2)] += 1
    print(f"DIFFICULTY: 初級 {c[1]}, 中級 {c[2]}, 進階 {c[3]} ({len(data['packs'])} packs)")


if __name__ == "__main__":
    main()
