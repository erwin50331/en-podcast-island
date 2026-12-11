#!/usr/bin/env python3
"""Build data/similar.json: for every episode, the episodes closest to it in meaning.

The site never calls an AI. This script runs ahead of time, turns each episode's own
quiz data (title, short description, the five questions and five words) into a vector
with an open-source embedding model, and stores each episode's nearest neighbours in a
small lookup file. No transcripts and no audio are used.

Usage:
    python3 scripts/similar.py                 # data/packs.json -> data/similar.json
    python3 scripts/similar.py --check         # exit 1 if similar.json is out of date

The same functions are imported by notebooks/similar_episodes.ipynb, which runs the
first full build on a Colab GPU and draws the topic map.
"""
import argparse, hashlib, json, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
MODEL = "BAAI/bge-m3"   # open-source, multilingual (the data mixes English and Chinese)
TOP_K = 10              # neighbours kept per episode (the site shows up to 6)
SAME_SHOW_CAP = 2       # at most this many of the K come from the episode's own show (Erwin 12/11: same show first, max 2)

ISLES = {"uk": "英倫小鎮", "us": "美國公路", "au": "紐澳海岸", "work": "職場英文", "know": "知識森林"}
ISLE_EN = {"uk": "British Town", "us": "American Road", "au": "AU / NZ Coast",
           "work": "Business English", "know": "Knowledge Forest"}


def load_packs(path=ROOT / "data" / "packs.json"):
    return json.loads(pathlib.Path(path).read_text(encoding="utf8"))["packs"]


def show_meta(index_html=ROOT / "index.html"):
    """Read show names and islands from the app itself, so there is one source of truth."""
    html = pathlib.Path(index_html).read_text(encoding="utf8")
    out = {}
    for sid, name, accent, cat in re.findall(
            r'\{id:"([a-z0-9]+)", name:"([^"]+)", host:"[^"]*", accent:"([^"]*)", cat:"([^"]*)"', html):
        if sid == "be" or cat == "work":
            isle = "work"
        elif cat == "mind":
            isle = "know"
        elif accent == "UK":
            isle = "uk"
        elif accent in ("AU", "NZ"):
            isle = "au"
        else:
            isle = "us"
        out[sid] = {"name": name, "isle": isle}
    return out


TEXT_RECIPE = "topic-v2"  # 2026-12-11: topic text only (the word lists made every episode look alike)


def episode_text(p):
    """The text that gets embedded: what the episode is about. Only fields already published in packs.json.

    Title, the episode description and the "story" questions (which ask what the episode says).
    The usage questions and word lists are left out on purpose: they are mostly general English
    phrases, so they pulled unrelated episodes together (tested 2026-12-11).
    """
    parts = [p.get("title", ""), p.get("desc", "")]
    parts += [q["q"] for q in p.get("questions", []) if q.get("kind") == "story"]
    return "\n".join(s.strip() for s in parts if s and s.strip())


def embed(texts, model_name=MODEL, batch_size=32):
    """Unit-length vectors, one row per text. Uses a GPU when there is one."""
    from sentence_transformers import SentenceTransformer
    model = SentenceTransformer(model_name)
    model.max_seq_length = 512
    return model.encode(texts, batch_size=batch_size, normalize_embeddings=True,
                        show_progress_bar=True, convert_to_numpy=True)


def top_similar(vectors, packs, k=TOP_K, same_show_cap=SAME_SHOW_CAP):
    """For each episode: [(index, score 0-100), ...], best first.

    Cosine similarity. At most `same_show_cap` picks share the episode's own show, so a
    recommendation list is not just "more of the same podcast".
    """
    import numpy as np
    sims = vectors @ vectors.T
    np.fill_diagonal(sims, -1)
    shows = [p["show"] for p in packs]
    out = []
    for i in range(len(packs)):
        picks, same = [], 0
        for j in np.argsort(-sims[i]):
            if shows[j] == shows[i]:
                if same >= same_show_cap:
                    continue
                same += 1
            picks.append((int(j), int(round(float(sims[i, j]) * 100))))
            if len(picks) == k:
                break
        out.append(picks)
    return out


def source_hash(packs):
    """Changes whenever any embedded text changes, so --check can spot a stale file."""
    h = hashlib.sha256()
    h.update(f"k{TOP_K}c{SAME_SHOW_CAP}{TEXT_RECIPE}".encode())   # changing the settings also marks the file stale
    for p in packs:
        h.update(p["id"].encode())
        h.update(episode_text(p).encode("utf8"))
    return h.hexdigest()[:16]


def build_doc(packs, top, model_name=MODEL):
    return {
        "note": "Computed by a program from each episode's title, description, questions "
                "and words. Not hand-picked. See scripts/similar.py.",
        "model": model_name,
        "source": source_hash(packs),
        "ids": [p["id"] for p in packs],
        "top": [[[j, s] for j, s in row] for row in top],   # [index into ids, score 0-100]
    }


def write_doc(doc, path=ROOT / "data" / "similar.json"):
    pathlib.Path(path).write_text(
        json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf8")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--packs", default=str(ROOT / "data" / "packs.json"))
    ap.add_argument("--out", default=str(ROOT / "data" / "similar.json"))
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    packs = load_packs(a.packs)
    out = pathlib.Path(a.out)
    src = source_hash(packs)
    fresh = lambda p: p.exists() and json.loads(p.read_text(encoding="utf8")).get("source") == src
    if fresh(out) and fresh(MAP_OUT):
        print("similar.json and topic-map.json are up to date")
        return 0
    if a.check:
        print("similar.json or topic-map.json is out of date")
        return 1
    vectors = embed([episode_text(p) for p in packs])
    write_doc(build_doc(packs, top_similar(vectors, packs)), out)
    write_map(packs, vectors, src)
    print(f"wrote {out} and {MAP_OUT} for {len(packs)} episodes")
    return 0


MAP_OUT = ROOT / "data" / "topic-map.json"


def write_map(packs, vectors, src):
    """2-D positions for the README topic map (scripts/topic_map.py draws it). Same UMAP settings as the notebook."""
    import umap
    xy = umap.UMAP(n_neighbors=15, min_dist=0.15, metric="cosine", random_state=42).fit_transform(vectors)
    doc = {"note": "2-D topic map positions (UMAP of the same vectors). Computed by a program, not placed by hand.",
           "source": src, "ids": [p["id"] for p in packs],
           "xy": [[round(float(x), 3), round(float(y), 3)] for x, y in xy]}
    MAP_OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf8")


if __name__ == "__main__":
    sys.exit(main())
