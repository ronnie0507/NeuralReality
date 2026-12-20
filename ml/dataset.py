"""Validate browser features and keep recording sessions intact."""
from collections import Counter
from datetime import datetime
from pathlib import Path
import json
import random
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = json.loads((ROOT / "src/gesture/schema.json").read_text())
LABELS = SCHEMA["labels"]
CLASSES = {name: i for i, name in enumerate(LABELS)}


def validate(row):
    if not all(isinstance(row[k], str) and row[k] for k in ("id", "label", "session", "recordedAt")):
        raise ValueError("missing metadata")
    datetime.fromisoformat(row["recordedAt"])
    if row["hand"] not in ("Left", "Right") or row["label"] not in CLASSES:
        raise ValueError("unknown hand or label")
    t = np.asarray(row["timestamps"])
    x = np.asarray(row["features"])
    if (t.shape != (30,) or x.shape != (30, 67) or t.dtype.kind not in "fiu"
            or x.dtype.kind not in "fiu" or not np.isfinite(t).all() or not np.isfinite(x).all()):
        raise ValueError("bad dimensions or non-finite feature")
    if (np.diff(t) <= 0).any() or (np.diff(t) > SCHEMA["maxGapMs"]).any():
        raise ValueError("invalid frame interval")
    if not np.allclose(x[:, :3], 0) or not np.allclose(np.linalg.norm(x[:, 27:30], axis=1), 1, atol=1e-5):
        raise ValueError("invalid palm normalization")
    wrist = x[:, 63:65]
    if not np.allclose(np.diff(wrist, axis=0, prepend=wrist[:1]), x[:, 65:], atol=1e-6):
        raise ValueError("invalid displacement")
    return x.astype(np.float32)


def load(paths):
    rows, ids, vectors = [], set(), []
    rejected = Counter()
    for path in paths:
        doc = json.loads(path.read_text(encoding="utf-8-sig"))
        if doc.get("schema") != SCHEMA or not isinstance(doc.get("samples"), list):
            raise ValueError(f"Incompatible dataset format in {path}")
        for row in doc["samples"]:
            try:
                x = validate(row)
            except (ValueError, TypeError, KeyError, OverflowError) as exc:
                rejected[str(exc)] += 1
                continue
            if row["id"] in ids:
                rejected["repeated ID"] += 1
                continue
            # Also catch copies re-exported with new IDs or tiny numerical differences.
            if any(np.max(np.abs(x - prev)) < 0.005 for prev in vectors):
                rejected["near duplicate"] += 1
                continue
            ids.add(row["id"])
            vectors.append(x)
            rows.append({k: row[k] for k in ("id", "session", "label")})
    y = np.array([CLASSES[r["label"]] for r in rows], dtype=np.int64)
    summary = {"counts": dict(zip(LABELS, np.bincount(y, minlength=len(LABELS)).tolist())),
               "sessions": len({r["session"] for r in rows}), "excluded": dict(rejected)}
    return np.asarray(vectors), y, rows, summary


def split(rows, seed):
    groups = sorted({r["session"] for r in rows})
    n = len(groups)
    if n < 3:
        raise ValueError("Need at least three distinct sessions with every gesture represented in each split.")
    rng = random.Random(seed)
    most_balanced = None
    best = float("inf")
    # Search session assignments using only class counts, never predictions.
    counts = np.zeros((n, len(LABELS)), dtype=int)
    for row in rows:
        counts[groups.index(row["session"]), CLASSES[row["label"]]] += 1
    total = counts.sum(0)
    if np.any((counts > 0).sum(0) < 3):
        raise ValueError("Collect each gesture in at least three different sessions.")
    k = max(1, round(n * .15))
    for _ in range(1000):
        order = rng.sample(range(n), n)
        parts = [order[2*k:], order[:k], order[k:2*k]]
        sizes = np.array([counts[part].sum(0) for part in parts])
        if not sizes.all():
            continue
        score = np.square(sizes / total - np.array([[.7], [.15], [.15]])).sum()
        if score < best:
            best = score
            most_balanced = [{groups[i] for i in part} for part in parts]
    if most_balanced is None:
        raise ValueError("No complete session split found. Record more full sessions.")
    return {name: [i for i, row in enumerate(rows) if row["session"] in sessions]
            for name, sessions in zip(("train", "validation", "test"), most_balanced)}


if __name__ == "__main__":
    import sys
    _, _, records, report = load([Path(p) for p in sys.argv[1:]] or sorted((ROOT/"ml/data").glob("*.json")))
    print(json.dumps(report, indent=2))
    try:
        print({k: len(v) for k,v in split(records, 42).items()})
    except ValueError as error:
        raise SystemExit(str(error))
