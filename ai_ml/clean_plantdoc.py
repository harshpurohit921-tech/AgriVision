"""
AgriVision — PlantDoc Final Cleanup (Zero-Leakage Group Splits & Label Review CSV).

Does NOT modify:
  - Original downloaded PlantDoc directory (ai_ml/data/plantdoc_clean)
  - Production models (artifacts/crop_classifier.pt)
  - Application code (engines/image_engine.py, backend, frontend)

Outputs:
  - artifacts/plantdoc_clean_manifest.csv
  - artifacts/plantdoc_label_review.csv
  - artifacts/plantdoc_clean_audit.json
"""

from __future__ import annotations

import csv
import hashlib
import json
import random
from collections import Counter, defaultdict
from pathlib import Path

from PIL import Image

BASE_DIR = Path(__file__).resolve().parent
PLANTDOC_DIR = BASE_DIR / "data" / "plantdoc_clean"
ARTIFACTS_DIR = BASE_DIR / "artifacts"
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}
SEED = 42
DHASH_THRESHOLD = 4

HEALTHY_KEYWORDS = ("leaf",)  # Refined below: PlantDoc healthy classes lack disease words
DISEASE_WORDS = (
    "scab", "rust", "spot", "blight", "rot", "mildew", "virus", "mold", "mites", "septoria"
)


def is_healthy_class(name: str) -> bool:
    low = name.lower()
    return not any(w in low for w in DISEASE_WORDS)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def dhash64(path: Path) -> int | None:
    try:
        with Image.open(path) as im:
            gray = im.convert("L").resize((9, 8), Image.Resampling.BILINEAR)
            pixels = list(gray.get_flattened_data()) if hasattr(gray, "get_flattened_data") else list(gray.getdata())
        bits = 0
        for row in range(8):
            off = row * 9
            for col in range(8):
                bits = (bits << 1) | (1 if pixels[off + col] > pixels[off + col + 1] else 0)
        return bits
    except Exception:
        return None


class UnionFind:
    def __init__(self, n: int) -> None:
        self.parent = list(range(n))

    def find(self, x: int) -> int:
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a: int, b: int) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.parent[rb] = ra


def main() -> None:
    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    items: list[dict] = []

    for split_folder in ("train", "test"):
        sdir = PLANTDOC_DIR / split_folder
        if not sdir.exists():
            continue
        for cdir in sorted(d for d in sdir.iterdir() if d.is_dir()):
            for p in sorted(cdir.iterdir()):
                if p.suffix.lower() not in IMAGE_EXTS:
                    continue
                dh = dhash64(p)
                if dh is None:
                    continue
                items.append({
                    "path": str(p),
                    "orig_split": split_folder,
                    "class_name": cdir.name,
                    "binary_label": "healthy" if is_healthy_class(cdir.name) else "damaged",
                    "sha256": sha256_file(p),
                    "dhash": dh,
                })

    n = len(items)
    uf = UnionFind(n)
    sha_first: dict[str, int] = {}
    conflict_rows: list[dict] = []

    # 1. Link exact SHA-256 duplicates
    for i, it in enumerate(items):
        s = it["sha256"]
        if s in sha_first:
            j = sha_first[s]
            uf.union(i, j)
            if items[i]["class_name"] != items[j]["class_name"]:
                conflict_rows.append({
                    "group_id": "",
                    "class_a": items[j]["class_name"],
                    "path_a": items[j]["path"],
                    "class_b": items[i]["class_name"],
                    "path_b": items[i]["path"],
                    "hamming_dist": 0,
                    "reason": "exact_sha256_label_conflict",
                })
        else:
            sha_first[s] = i

    # 2. Link perceptual near-duplicates (dHash Hamming distance <= 4)
    for i in range(n):
        hi = items[i]["dhash"]
        for j in range(i + 1, n):
            dist = (hi ^ items[j]["dhash"]).bit_count()
            if dist <= DHASH_THRESHOLD:
                uf.union(i, j)
                if items[i]["class_name"] != items[j]["class_name"]:
                    conflict_rows.append({
                        "group_id": "",
                        "class_a": items[i]["class_name"],
                        "path_a": items[i]["path"],
                        "class_b": items[j]["class_name"],
                        "path_b": items[j]["path"],
                        "hamming_dist": dist,
                        "reason": "near_duplicate_dhash_label_conflict",
                    })

    # Build groups
    groups: dict[int, list[int]] = defaultdict(list)
    for i in range(n):
        groups[uf.find(i)].append(i)

    # Identify conflicting groups (kept OUT of clean train/val/test until manually reviewed!)
    conflicting_roots: set[int] = set()
    for root, idxs in groups.items():
        labels = {items[i]["class_name"] for i in idxs}
        if len(labels) > 1:
            conflicting_roots.add(root)

    # Stamp group IDs on conflict CSV rows
    for row in conflict_rows:
        # Match by path_a
        for i, it in enumerate(items):
            if it["path"] == row["path_a"]:
                row["group_id"] = f"grp_{uf.find(i)}"
                break

    # Deduplicate exact SHA-256 within clean groups & assign entire group to ONE split
    rng = random.Random(SEED)
    clean_groups = [r for r in sorted(groups.keys()) if r not in conflicting_roots]
    rng.shuffle(clean_groups)

    n_cg = len(clean_groups)
    n_train = int(round(n_cg * 0.70))
    n_val = int(round(n_cg * 0.15))

    split_of_root: dict[int, str] = {}
    for idx, r in enumerate(clean_groups):
        if idx < n_train:
            split_of_root[r] = "train"
        elif idx < n_train + n_val:
            split_of_root[r] = "val"
        else:
            split_of_root[r] = "test"

    manifest_rows: list[dict] = []
    exact_dups_removed = 0
    seen_clean_sha: set[str] = set()
    per_split_class: dict[str, Counter[str]] = {"train": Counter(), "val": Counter(), "test": Counter()}
    per_split_binary: dict[str, Counter[str]] = {"train": Counter(), "val": Counter(), "test": Counter()}

    for r in clean_groups:
        sp = split_of_root[r]
        for i in groups[r]:
            it = items[i]
            if it["sha256"] in seen_clean_sha:
                exact_dups_removed += 1
                continue
            seen_clean_sha.add(it["sha256"])
            per_split_class[sp][it["class_name"]] += 1
            per_split_binary[sp][it["binary_label"]] += 1
            manifest_rows.append({
                "path": it["path"],
                "split": sp,
                "class_name": it["class_name"],
                "binary_label": it["binary_label"],
                "group_id": f"grp_{r}",
                "sha256": it["sha256"],
                "dhash": f"{it['dhash']:016x}",
            })

    # Verify ZERO cross-split group / dHash / SHA leakage on final manifest!
    group_splits: dict[str, set[str]] = defaultdict(set)
    for row in manifest_rows:
        group_splits[row["group_id"]].add(row["split"])
    cross_split_group_leaks = sum(1 for sp_set in group_splits.values() if len(sp_set) > 1)

    # Identify classes with < 20 total clean images
    total_per_class = Counter()
    for sp in ("train", "val", "test"):
        total_per_class.update(per_split_class[sp])
    low_sample_classes = {k: v for k, v in sorted(total_per_class.items()) if v < 20}

    # Compute inverse-frequency class weights for Model A binary training (train split only!)
    tr_h = per_split_binary["train"]["healthy"]
    tr_d = per_split_binary["train"]["damaged"]
    tr_tot = tr_h + tr_d
    binary_weights = {
        "healthy": round(tr_tot / (2.0 * max(1, tr_h)), 4),
        "damaged": round(tr_tot / (2.0 * max(1, tr_d)), 4),
    }

    # Write manifest CSV
    manifest_path = ARTIFACTS_DIR / "plantdoc_clean_manifest.csv"
    with manifest_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["path", "split", "class_name", "binary_label", "group_id", "sha256", "dhash"])
        w.writeheader()
        w.writerows(manifest_rows)

    # Write label-review CSV
    review_path = ARTIFACTS_DIR / "plantdoc_label_review.csv"
    with review_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["group_id", "class_a", "path_a", "class_b", "path_b", "hamming_dist", "reason"])
        w.writeheader()
        w.writerows(conflict_rows)

    # Write audit JSON
    audit = {
        "seed": SEED,
        "dhash_threshold": DHASH_THRESHOLD,
        "source_total_images": n,
        "total_groups": len(groups),
        "conflicting_groups_excluded": len(conflicting_roots),
        "conflicting_images_excluded": sum(len(groups[r]) for r in conflicting_roots),
        "conflict_pairs_logged": len(conflict_rows),
        "exact_duplicates_removed": exact_dups_removed,
        "clean_manifest_images": len(manifest_rows),
        "cross_split_group_leakage": cross_split_group_leaks,
        "binary_counts": {sp: dict(c) for sp, c in per_split_binary.items()},
        "binary_class_weights_for_train": binary_weights,
        "low_sample_classes_under_20": low_sample_classes,
        "per_class_counts": {sp: dict(sorted(c.items())) for sp, c in per_split_class.items()},
    }
    audit_path = ARTIFACTS_DIR / "plantdoc_clean_audit.json"
    audit_path.write_text(json.dumps(audit, indent=2), encoding="utf-8")

    print(f"SOURCE IMAGES:                {n}")
    print(f"TOTAL GROUPS (dHash <= {DHASH_THRESHOLD}):    {len(groups)}")
    print(f"CONFLICTING GROUPS EXCLUDED:  {len(conflicting_roots)} ({audit['conflicting_images_excluded']} images -> plantdoc_label_review.csv)")
    print(f"EXACT DUPLICATES REMOVED:     {exact_dups_removed}")
    print(f"CLEAN MANIFEST IMAGES:        {len(manifest_rows)}")
    print(f"CROSS-SPLIT GROUP LEAKAGE:    {cross_split_group_leaks}")
    print(f"BINARY COUNTS:                {audit['binary_counts']}")
    print(f"BINARY LOSS WEIGHTS (train):  {binary_weights}")
    print(f"LOW-SAMPLE CLASSES (<20):     {low_sample_classes}")


if __name__ == "__main__":
    main()
