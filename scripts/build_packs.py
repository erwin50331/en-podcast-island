#!/usr/bin/env python3
"""Build data/packs.json from exported question packs.

Input: a folder of pack documents, one JSON file per episode named <episode id>.json
(the shape the private build stores in its "packs" collection).

Only packs marked original=true are published. Each question is checked, unknown
fields are dropped, and transcript links that are not the show's own source are removed.

Spotify ids: a pack's doc id is used as its Spotify episode id unless data/spotify-ids.json maps it
({"<pack id>": "<Spotify episode id>" or null}). null means no playable Spotify episode ("noSp").
Packs made from official notes/RSS get a fresh doc id, so add their real Spotify id there
(scripts/check_play.py lists packs whose id is not a live Spotify episode).

Hidden packs: ids listed in data/hidden-packs.json ({"<pack id>": {"title", "why"}}) are left out of
packs.json (Erwin's choice to take an episode off the site; the pack stays in the database, so
removing the id from that file brings it back).

Pinned packs: for ids listed in data/pinned-packs.json ({"<pack id>": "why"}) the title, desc and questions
already in packs.json are kept instead of the database copy. Packs written to the database by an agent
that retyped the text can pick up wrong Chinese characters; the files merged into packs.json are the
checked originals. To fix a pinned pack, edit packs.json (and the database), not only the database.

Release dates: data/ep-dates.json ({"<pack id>": "YYYY-MM-DD"}) overrides a pack's "date" with the
episode's Spotify release date, converted to the show's home time zone (scripts/check_play.py fills it in
weekly for new packs). The database date was sometimes the day the pack was written, or only a month.

Extra questions: data/packs-extra.json ({"<pack id>": [question, ...]}) is appended to the pack's
questions at export. It was emptied on 2026-12-12: the 5 extras per episode added on 2026-12-11 were
written from the episode topic only, not checked against a transcript or show notes, so listeners were
asked about words the episode never used (Erwin: remove them). Only put questions here whose word or
phrase has been checked against the episode's own source text. Target is 8 questions per episode.

Each pack also gets "lv" (estimated difficulty, see scripts/difficulty.py; needs the
wordfreq package, which is pip-installed automatically if missing).

Usage:  python3 scripts/build_packs.py <export folder> [data/packs.json]
        python3 scripts/build_packs.py --ids-only [data/packs.json]   (only re-apply spotify-ids.json)
"""
import json, sys, pathlib, datetime, re

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from difficulty import add_levels  # noqa: E402  程式估算的難度 lv (1 初級 / 2 中級 / 3 進階)

BLOCKED_TX_HOSTS = ("happyscribe.com",)
KINDS = {"usage", "story"}


# Questions must teach English usage, never a show's ads, sponsors, self-promotion or
# admin details (how to join a quiz, email the show, subscribe, buy a course, the host's
# book or other videos, where an episode was recorded...). These patterns only flag
# candidates for a human/AI re-check; they do not block the build.
PROMO_PATTERNS = re.compile(
    r"\b(?:sponsor|advert|promo code|discount code|coupon|subscribe|newsletter|patreon|premium member"
    r"|membership|course students|sign up|enroll?|take part in|subject line|email the show"
    r"|write in to|send (us|in) |get in touch with us|listeners? (can|should|asked)|listener question"
    r"|our (website|app|course)|book (is )?called|guest's book|ted talk|also known as"
    r"|motto|show describes itself|how does the show|where was this episode recorded"
    r"|this episode (was|is) (made|released|recorded)|part \d of this series|later in the show"
    r"|point listeners to|first time .?on mic)\b",
    re.I,
)


def promo_flags(packs):
    out = []
    for p in packs:
        for i, q in enumerate(p["questions"]):
            text = " ".join([q["q"], " ".join(q.get("opts", [])), str(q.get("a", ""))])
            if PROMO_PATTERNS.search(text):
                out.append((p["id"], p["show"], i, q["q"]))
    return out


def clean_q(q):
    if not isinstance(q, dict) or not isinstance(q.get("q"), str) or not q["q"].strip():
        return None
    out = {"type": q.get("type"), "q": q["q"].strip()}
    if q.get("type") == "mc":
        opts = q.get("opts")
        a = q.get("a")
        if not (isinstance(opts, list) and len(opts) >= 2 and isinstance(a, int) and 0 <= a < len(opts)):
            return None
        out["opts"] = [str(o) for o in opts]
        out["a"] = a
    elif q.get("type") == "fill":
        if not q.get("a"):
            return None
        out["a"] = str(q["a"])
        alt = [str(x) for x in (q.get("alt") or []) if str(x).strip()]
        if alt:
            out["alt"] = alt
    else:
        return None
    for k in ("word", "zh", "ex"):
        if q.get(k):
            out[k] = str(q[k])
    if q.get("kind") in KINDS:
        out["kind"] = q["kind"]
    return out


def clean_pack(pid, d):
    if d.get("original") is not True:
        return None, "not original"
    qs = [x for x in (clean_q(q) for q in d.get("questions") or []) if x]
    if len(qs) < 2:
        return None, "fewer than 2 valid questions"
    p = {
        "id": pid,
        "show": str(d.get("show") or ""),
        "title": str(d.get("title") or ""),
        "date": str(d.get("date") or ""),
        "min": int(d.get("min") or 0),
        "desc": str(d.get("desc") or ""),
        "questions": qs,
    }
    if d.get("url"):
        p["url"] = str(d["url"])
    tx = d.get("tx") or {}
    url = str(tx.get("url") or "")
    if url.startswith("https://") and not any(h in url for h in BLOCKED_TX_HOSTS):
        p["tx"] = {"url": url}
    if d.get("yt"):
        p["yt"] = str(d["yt"])
    return p, None


def apply_tx_links(packs, path):
    """Official transcript links checked by hand (data/tx-links.json: id -> {"url", "full"?}).
    They replace the pack's tx. "full": true marks a file whose name doesn't say "transcript"
    but which was opened and checked to contain the full episode transcript."""
    links = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    n = 0
    for p in packs:
        t = links.get(p["id"])
        if t and str(t.get("url", "")).startswith("https://"):
            p["tx"] = {"url": t["url"], **({"full": True} if t.get("full") else {})}
            n += 1
    return n


def apply_extras(packs, path):
    extra = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    n = 0
    for p in packs:
        have = {q["q"] for q in p["questions"]}
        for q in extra.get(p["id"], []):
            cq = clean_q(q)
            if cq and cq["q"] not in have:
                p["questions"].append(cq)
                have.add(cq["q"])
                n += 1
    return n


def apply_ep_dates(packs, path):
    """Set each pack's "date" from data/ep-dates.json (Spotify release dates). Returns how many changed."""
    dates = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    n = 0
    for p in packs:
        d = dates.get(p["id"])
        if isinstance(d, str) and re.fullmatch(r"\d{4}-\d{2}(-\d{2})?", d) and p.get("date") != d:
            p["date"] = d
            n += 1
    return n


def apply_spotify_ids(packs, idmap_path):
    """Set "sp" (real Spotify episode id) or "noSp" on packs listed in data/spotify-ids.json."""
    idmap = json.loads(idmap_path.read_text(encoding="utf-8")) if idmap_path.exists() else {}
    for p in packs:
        p.pop("sp", None)
        p.pop("noSp", None)
        if p["id"] in idmap:
            sp = idmap[p["id"]]
            if isinstance(sp, str) and re.fullmatch(r"[A-Za-z0-9]{22}", sp):
                if sp != p["id"]:
                    p["sp"] = sp
            else:
                p["noSp"] = True


def main():
    if sys.argv[1:2] == ["--ids-only"]:
        # Re-apply data/spotify-ids.json to an existing packs.json (no export needed).
        dst = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else "data/packs.json")
        data = json.loads(dst.read_text(encoding="utf-8"))
        apply_spotify_ids(data["packs"], dst.parent / "spotify-ids.json")
        apply_tx_links(data["packs"], dst.parent / "tx-links.json")
        apply_ep_dates(data["packs"], dst.parent / "ep-dates.json")
        dst.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        n = sum(1 for p in data["packs"] if "sp" in p)
        print(f"applied Spotify ids: {n} packs with sp, {sum(1 for p in data['packs'] if p.get('noSp'))} noSp")
        return
    src = pathlib.Path(sys.argv[1])
    dst = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else "data/packs.json")
    packs, skipped = [], []
    for f in sorted(src.glob("*.json")):
        try:
            d = json.loads(f.read_text(encoding="utf-8"))
        except Exception as e:  # noqa: BLE001
            skipped.append((f.stem, f"unreadable: {e}"))
            continue
        p, why = clean_pack(f.stem, d)
        if p:
            packs.append(p)
        else:
            skipped.append((f.stem, why))
    apply_spotify_ids(packs, dst.parent / "spotify-ids.json")
    print(f"tx-links.json: set official transcript links on {apply_tx_links(packs, dst.parent / 'tx-links.json')} packs")
    hidden_path = dst.parent / "hidden-packs.json"
    hidden = json.loads(hidden_path.read_text(encoding="utf-8")) if hidden_path.exists() else {}
    if hidden:
        before = len(packs)
        packs = [p for p in packs if p["id"] not in hidden]
        print(f"hidden-packs.json: left out {before - len(packs)} packs")
    # Whole shows that must stay off the site (data/hidden-shows.json: {"<show id>": "why"}),
    # e.g. publishers whose terms need permission before their content is used with AI. New packs too.
    hs_path = dst.parent / "hidden-shows.json"
    hidden_shows = json.loads(hs_path.read_text(encoding="utf-8")) if hs_path.exists() else {}
    if hidden_shows:
        before = len(packs)
        packs = [p for p in packs if p.get("show") not in hidden_shows]
        print(f"hidden-shows.json: left out {before - len(packs)} packs of {', '.join(sorted(hidden_shows))}")
    pinned_path = dst.parent / "pinned-packs.json"
    pinned = json.loads(pinned_path.read_text(encoding="utf-8")) if pinned_path.exists() else {}
    if pinned:
        try:
            old = {p["id"]: p for p in json.loads(dst.read_text(encoding="utf-8"))["packs"]}
        except Exception:  # noqa: BLE001
            old = {}
        n = 0
        for p in packs:
            o = old.get(p["id"])
            if p["id"] in pinned and o:
                for k in ("title", "desc", "questions"):
                    if k in o:
                        p[k] = o[k]
                n += 1
        print(f"pinned-packs.json: kept the packs.json text of {n} packs")
    print(f"ep-dates.json: set the Spotify release date on {apply_ep_dates(packs, dst.parent / 'ep-dates.json')} packs")
    print(f"packs-extra.json: added {apply_extras(packs, dst.parent / 'packs-extra.json')} extra questions")
    packs.sort(key=lambda p: (p["date"], p["id"]), reverse=True)
    previous = {}
    try:
        previous = {p["id"]: p["lv"] for p in json.loads(dst.read_text(encoding="utf-8"))["packs"] if "lv" in p}
    except Exception:  # noqa: BLE001
        pass
    if add_levels(packs, previous):
        c = [sum(1 for p in packs if p.get("lv") == k) for k in (1, 2, 3)]
        print(f"DIFFICULTY: 初級 {c[0]}, 中級 {c[1]}, 進階 {c[2]}")
    now = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat()
    out = {"version": now, "count": len(packs), "packs": packs}
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {len(packs)} packs to {dst} ({dst.stat().st_size // 1024} KB); skipped {len(skipped)}")
    for pid, why in skipped:
        print(f"  skip {pid}: {why}")
    flags = promo_flags(packs)
    if flags:
        print(f"PROMO CHECK: {len(flags)} question(s) look like ads/self-promotion/admin; review and rewrite:")
        for pid, show, i, q in flags:
            print(f"  {show} {pid} q{i}: {q}")
    else:
        print("PROMO CHECK: no questions flagged")
    counts_check(packs, dst.parent / "counts.json")


def counts_check(packs, counts_path):
    """README text/images and promo video 2 use rounded-down numbers ("50+ 個節目・1,000+ 集").
    "fixed" in data/counts.json (set in scripts/counts.js) is what they say now. When the bank crosses
    the next step (shows: every 10, episodes: every 500) the weekly task should tell Erwin."""
    try:
        fixed = json.loads(counts_path.read_text(encoding="utf-8")).get("fixed") or {}
    except Exception:
        fixed = {}
    fs, fe = fixed.get("shows", 50), fixed.get("eps", 1000)
    live = [v for v in (packs.values() if isinstance(packs, dict) else packs) if not v.get("noSp")]
    shows, eps = len({v.get("show") for v in live}), len(live)
    ns, ne = shows // 10 * 10, eps // 500 * 500
    if ns > fs or ne > fe:
        print(f"COUNTS CHECK: 題庫已到約 {shows} 個節目、{eps} 集。README 文字與特色圖、宣傳片 2 字卡目前寫「{fs}+ 個節目・{fe:,}+ 集」，"
              f"該改成「{ns}+ 個節目・{ne:,}+ 集」。請在最後的回報裡提醒 Erwin（改完要把 scripts/counts.js 的 FIXED 調高）。")
    else:
        print(f"COUNTS CHECK: 約 {shows} 個節目、{eps} 集，README／宣傳片寫的「{fs}+・{fe:,}+」還不用改")


if __name__ == "__main__":
    main()
