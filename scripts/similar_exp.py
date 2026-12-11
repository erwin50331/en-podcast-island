"""Temporary experiment: embed episodes with different text recipes and save the vectors."""
import json, sys, pathlib, numpy as np
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import similar
packs = similar.load_packs()
def topic(p):
    parts = [p.get("title", ""), p.get("desc", "")]
    parts += [q["q"] for q in p.get("questions", []) if q.get("kind") == "story"]
    return "\n".join(s.strip() for s in parts if s and s.strip())
def topic_ex(p):
    parts = [topic(p)]
    for q in p.get("questions", []):
        if q.get("kind") != "story":
            if q.get("ex"): parts.append(q["ex"])
            parts.append(q["q"])
    return "\n".join(parts)
out = pathlib.Path("exp"); out.mkdir(exist_ok=True)
(out / "ids.json").write_text(json.dumps([p["id"] for p in packs]))
for name, fn in [("cur", similar.episode_text), ("topic", topic), ("topicex", topic_ex), ("title", lambda p: p.get("title", ""))]:
    v = similar.embed([fn(p) for p in packs])
    np.save(out / f"{name}.npy", v.astype(np.float16))
    print(name, v.shape)
# rerun
