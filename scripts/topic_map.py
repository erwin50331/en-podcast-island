"""Draws the README topic map (docs/readme/topic-map.png) from data/topic-map.json.

data/topic-map.json holds a 2-D position per episode, worked out by scripts/similar.py
(UMAP over the same bge-m3 vectors the recommendations use). This script only draws:
it keeps the episodes the site shows (packs.json minus Spotify-less "noSp" ones), places
the island and show labels automatically, and screenshots the SVG with headless Chrome.

  python scripts/topic_map.py [--chrome PATH] [--fonts DIR] [--out PNG]

--fonts is a folder with NotoSansTC.ttf and Outfit.ttf (the site's fonts). Without it the
map still renders with whatever fonts the machine has.
"""
import argparse, json, math, pathlib, shutil, subprocess, sys, tempfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import similar  # noqa: E402  (show -> island, same source of truth)

ROOT = similar.ROOT
W, H, PL, PR, PT, PB = 1600, 1120, 70, 70, 190, 150
ISL = [("uk", "英倫小鎮", "#B8402E"), ("us", "美國公路", "#6A2F8F"), ("au", "紐澳海岸", "#2A7BD0"),
       ("work", "職場英文", "#DDA800"), ("know", "知識森林", "#12A07A")]
COL = {k: c for k, _, c in ISL}


def esc(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def shown_points(packs, coords, shows):
    pos = dict(zip(coords["ids"], coords["xy"]))
    out = []
    for p in packs:
        if p.get("noSp") or p["id"] not in pos or p["show"] not in shows:
            continue
        x, y = pos[p["id"]]
        out.append({"id": p["id"], "show": p["show"], "isle": shows[p["show"]]["isle"], "x": x, "y": y})
    return out


def overlaps(r, rects, pad=10):
    x, y, w, h = r
    return any(x < a + c + pad and a < x + w + pad and y < b + d + pad and b < y + h + pad for a, b, c, d in rects)


def inside(r):
    x, y, w, h = r
    return x >= PL - 20 and x + w <= W - PR + 20 and y >= PT - 10 and y + h <= H - PB + 20


def place_labels(pts, shows):
    """Island pills go where each island is densest; show names on their show's median point."""
    rects, isle_labs, show_labs = [], [], []
    for k, name, c in sorted(ISL, key=lambda t: -sum(p["isle"] == t[0] for p in pts)):
        mine = [p for p in pts if p["isle"] == k]
        if not mine:
            continue
        w, h = 178, 42
        best = None
        for p in mine:
            dens = sum(1 for q in mine if (q["px"] - p["px"]) ** 2 + (q["py"] - p["py"]) ** 2 < 150 ** 2)
            other = sum(1 for q in pts if q["isle"] != k and (q["px"] - p["px"]) ** 2 + (q["py"] - p["py"]) ** 2 < 90 ** 2)
            r = (p["px"] - w / 2, p["py"] - h / 2, w, h)
            if not inside(r) or overlaps(r, rects, 24):
                continue
            score = dens - 1.5 * other
            if best is None or score > best[0]:
                best = (score, r)
        if best:
            rects.append(best[1])
            isle_labs.append((k, name, c, best[1], len(mine)))
    by_show = {}
    for p in pts:
        by_show.setdefault(p["show"], []).append(p)
    big = sorted(((s, v) for s, v in by_show.items() if len(v) >= 20), key=lambda t: -len(t[1]))
    for s, v in big:
        if len(show_labs) >= 8:
            break
        xs, ys = sorted(q["px"] for q in v), sorted(q["py"] for q in v)
        cx, cy = xs[len(xs) // 2], ys[len(ys) // 2]
        name = shows[s]["name"]
        w = 8.6 * len(name) + 8
        for dy in (0, -28, 28, -56, 56):
            r = (cx - w / 2, cy + dy - 14, w, 22)
            if inside(r) and not overlaps(r, rects, 6):
                rects.append(r)
                show_labs.append((name, cx, cy + dy))
                break
    return isle_labs, show_labs


def svg(pts, shows):
    xs, ys = [p["x"] for p in pts], [p["y"] for p in pts]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    for p in pts:
        p["px"] = PL + (p["x"] - x0) / (x1 - x0) * (W - PL - PR)
        p["py"] = H - PB - (p["y"] - y0) / (y1 - y0) * (H - PT - PB)
    isle_labs, show_labs = place_labels(pts, shows)
    blobs = "".join(
        f'<g fill="{c}" opacity=".13" filter="url(#b)">'
        + "".join(f'<circle cx="{p["px"]:.1f}" cy="{p["py"]:.1f}" r="30"/>' for p in pts if p["isle"] == k)
        + "</g>" for k, _, c in ISL)
    dots = "".join(f'<circle cx="{p["px"]:.1f}" cy="{p["py"]:.1f}" r="5" fill="{COL[p["isle"]]}" stroke="#FBF8F1" stroke-width="1.6"/>' for p in pts)
    sl = "".join(
        f'<text x="{x:.1f}" y="{y:.1f}" font-family="Outfit" font-size="16" font-weight="500" fill="#3A3C41" text-anchor="middle" '
        f'paint-order="stroke" stroke="#FBF8F1" stroke-opacity=".92" stroke-width="7" stroke-linejoin="round">{esc(n)}</text>'
        for n, x, y in show_labs)
    il = "".join(
        f'<g transform="translate({r[0]:.1f},{r[1]:.1f})"><rect width="{r[2]}" height="{r[3]}" rx="21" fill="#fff" stroke="#E4DFD2"/>'
        f'<circle cx="24" cy="21" r="7" fill="{c}"/><text x="40" y="27.5" font-size="19" font-weight="600" fill="#17181B">{name}</text>'
        f'<text x="{r[2] - 16}" y="27" font-size="15" fill="#85878D" text-anchor="end" font-family="Outfit">{n}</text></g>'
        for k, name, c, r, n in isle_labs)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}">
<defs><filter id="b" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="16"/></filter>
<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F4E5BA"/><stop offset=".45" stop-color="#D2B06A"/><stop offset=".68" stop-color="#EFDCA6"/><stop offset="1" stop-color="#B8914A"/></linearGradient></defs>
<rect width="{W}" height="{H}" fill="#FBF8F1"/>
<rect x="24" y="24" width="{W - 48}" height="{H - 48}" rx="36" fill="none" stroke="#EAE3D2" stroke-width="2"/>
<text x="70" y="92" font-size="46" font-weight="700" fill="#17181B"><tspan font-family="Outfit">{len(pts)}</tspan> 集的主題地圖</text>
<rect x="72" y="112" width="96" height="6" rx="3" fill="url(#g)"/>
<text x="70" y="156" font-size="22" fill="#5E6066">每個點是一集。兩集談的東西越像，點就靠得越近；顏色是它所在的島。</text>
{blobs}{dots}{sl}{il}
<text x="70" y="{H - 62}" font-size="17" fill="#85878D">位置由程式計算，不是人工排的。只用每集的標題、節目說明、題目與單字；沒有用逐字稿或音檔。每次題庫更新自動重畫。</text>
<text x="{W - 70}" y="{H - 62}" font-size="17" fill="#85878D" text-anchor="end">Podcast 闖關島</text>
</svg>'''


def find_chrome(given):
    for c in [given, "google-chrome", "chromium", "chromium-browser", "/opt/pw-browsers/chromium"]:
        if c and shutil.which(c):
            return shutil.which(c)
    for c in pathlib.Path("/opt/pw-browsers").glob("chromium-*/chrome-linux/chrome"):
        return str(c)
    sys.exit("no Chrome found (pass --chrome)")


def render(svg_text, out, chrome, fonts):
    tmp = pathlib.Path(tempfile.mkdtemp())
    ff = ""
    if fonts:
        fonts = pathlib.Path(fonts).resolve()
        ff = (f'@font-face{{font-family:"Noto Sans TC";src:url("{(fonts / "NotoSansTC.ttf").as_uri()}");font-weight:100 900}}'
              f'@font-face{{font-family:Outfit;src:url("{(fonts / "Outfit.ttf").as_uri()}");font-weight:100 900}}')
    (tmp / "map.html").write_text(
        f'<!doctype html><meta charset="utf8"><style>{ff}html,body{{margin:0;background:#FBF8F1;overflow:hidden}}'
        f'svg{{display:block;font-family:Outfit,"Noto Sans TC","Noto Sans CJK TC",sans-serif}}</style>{svg_text}', encoding="utf8")
    shot = tmp / "map.png"
    subprocess.run([chrome, "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
                    "--force-device-scale-factor=1", f"--window-size={W},{H}", "--virtual-time-budget=4000",
                    f"--screenshot={shot}", (tmp / "map.html").as_uri()], check=True, capture_output=True)
    pathlib.Path(out).parent.mkdir(parents=True, exist_ok=True)
    shutil.copy(shot, out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--coords", default=str(ROOT / "data" / "topic-map.json"))
    ap.add_argument("--out", default=str(ROOT / "docs" / "readme" / "topic-map.png"))
    ap.add_argument("--chrome")
    ap.add_argument("--fonts")
    a = ap.parse_args()
    packs = similar.load_packs()
    coords = json.loads(pathlib.Path(a.coords).read_text(encoding="utf8"))
    pts = shown_points(packs, coords, similar.show_meta())
    render(svg(pts, similar.show_meta()), a.out, find_chrome(a.chrome), a.fonts)
    print(f"drew {a.out}: {len(pts)} episodes")
    return len(pts)


if __name__ == "__main__":
    main()
