#!/usr/bin/env python3
"""Check that every episode in data/packs.json can be played in the site's player.

For each pack the Spotify episode id the site will use is checked with Spotify's public
oEmbed endpoint (no login needed). 200 = the episode exists; 404/500 = Spotify has no
such episode (wrong id, or the episode was taken down).

Writes data/play-check.json:
  {"checked_at": ..., "checked": N, "bad": [{"id", "show", "title", "date", "sp", "status"}]}

The weekly question-pack task reads this report: it looks up the right Spotify id for each
bad episode (Spotify search) and puts it in data/spotify-ids.json, or maps the pack to null
(no playable episode, hidden from recommendations) and tells Erwin.

Runs on GitHub Actions (.github/workflows/check-play.yml). Usage:
  python3 scripts/check_play.py [data/packs.json] [data/play-check.json]
"""
import datetime
import json
import pathlib
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

SP_RE = re.compile(r"^[A-Za-z0-9]{22}$")
UA = "podcast-island-link-check/1.0"


def spotify_id(p):
    if p.get("noSp"):
        return None
    sp = p.get("sp") or p["id"]
    return sp if SP_RE.match(sp) else None


def status(sp):
    url = "https://open.spotify.com/oembed?url=" + urllib.parse.quote(f"https://open.spotify.com/episode/{sp}", safe="")
    for attempt in range(8):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=20) as r:
                return r.status
        except urllib.error.HTTPError as e:
            if e.code == 429 or e.code >= 502:
                time.sleep(int(e.headers.get("Retry-After") or 0) or 20 * (attempt + 1))
                continue
            return e.code
        except Exception:  # noqa: BLE001  network hiccup
            time.sleep(10 * (attempt + 1))
    return "unchecked"


def main():
    src = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "data/packs.json")
    dst = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else "data/play-check.json")
    packs = json.loads(src.read_text(encoding="utf-8"))["packs"]
    bad, checked = [], 0
    for p in packs:
        sp = spotify_id(p)
        if not sp:
            continue  # BBC / YouTube episodes, or packs already marked noSp
        st = status(sp)
        checked += 1
        if st != 200:
            bad.append({"id": p["id"], "show": p["show"], "title": p["title"], "date": p["date"], "sp": sp, "status": st})
            print(f"BAD {st} {p['show']} {p['id']} {p['title']}")
        time.sleep(0.3)
    now = datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0).isoformat()
    dst.write_text(json.dumps({"checked_at": now, "checked": checked, "bad": bad}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"checked {checked}, bad {len(bad)} -> {dst}")


if __name__ == "__main__":
    main()
