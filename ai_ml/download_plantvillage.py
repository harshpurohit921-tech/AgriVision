"""
Downloads a balanced subset of the official PlantVillage dataset (spMohanty/PlantVillage-Dataset)
with SHA-256 deduplication and deterministic stratified train/val/test splitting (70/15/15)
to prevent data leakage.
"""

from __future__ import annotations

import concurrent.futures
import hashlib
import json
import random
import urllib.request
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data" / "plantvillage_split"

SELECTED_CLASSES = [
    "Corn_(maize)___healthy",
    "Corn_(maize)___Common_rust_",
    "Corn_(maize)___Northern_Leaf_Blight",
    "Pepper,_bell___healthy",
    "Pepper,_bell___Bacterial_spot",
    "Potato___healthy",
    "Potato___Early_blight",
    "Potato___Late_blight",
    "Tomato___healthy",
    "Tomato___Early_blight",
    "Tomato___Late_blight",
    "Tomato___Tomato_Yellow_Leaf_Curl_Virus",
]

IMAGES_PER_CLASS = 100
SEED = 42


def _fetch_json(url: str) -> list[dict]:
    req = urllib.request.Request(url, headers={"User-Agent": "AgriVision-Trainer/1.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _download_bytes(url: str) -> bytes | None:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "AgriVision-Trainer/1.0"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            return resp.read()
    except Exception:
        return None


def main() -> None:
    rng = random.Random(SEED)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    for split in ("train", "val", "test"):
        (DATA_DIR / split).mkdir(parents=True, exist_ok=True)

    seen_hashes: set[str] = set()
    manifest: dict[str, dict] = {}

    for cls_name in SELECTED_CLASSES:
        print(f"Fetching file listing for {cls_name}...", flush=True)
        api_url = f"https://api.github.com/repos/spMohanty/PlantVillage-Dataset/contents/raw/color/{urllib.request.quote(cls_name)}"
        entries = _fetch_json(api_url)
        img_entries = [
            e for e in entries
            if e.get("type") == "file"
            and e.get("name", "").lower().endswith((".jpg", ".jpeg", ".png"))
            and e.get("download_url")
        ]
        rng.shuffle(img_entries)
        # Take extra candidates in case of duplicates or download failures
        candidates = img_entries[: IMAGES_PER_CLASS + 25]

        # Download concurrently
        unique_items: list[tuple[str, bytes]] = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
            futures = {
                pool.submit(_download_bytes, e["download_url"]): e["name"]
                for e in candidates
            }
            for fut in concurrent.futures.as_completed(futures):
                if len(unique_items) >= IMAGES_PER_CLASS:
                    break
                name = futures[fut]
                raw = fut.result()
                if not raw or len(raw) < 1024:
                    continue
                digest = hashlib.sha256(raw).hexdigest()
                if digest in seen_hashes:
                    continue
                seen_hashes.add(digest)
                unique_items.append((name, raw))

        rng.shuffle(unique_items)
        n = len(unique_items)
        n_train = int(n * 0.70)
        n_val = int(n * 0.15)
        splits = {
            "train": unique_items[:n_train],
            "val": unique_items[n_train : n_train + n_val],
            "test": unique_items[n_train + n_val :],
        }

        for split_name, items in splits.items():
            cls_dir = DATA_DIR / split_name / cls_name
            cls_dir.mkdir(parents=True, exist_ok=True)
            for fname, raw in items:
                safe_name = fname.replace(" ", "_")
                out_path = cls_dir / safe_name
                if not out_path.exists():
                    out_path.write_bytes(raw)

        manifest[cls_name] = {k: len(v) for k, v in splits.items()}
        print(f"  Saved {cls_name}: {manifest[cls_name]}", flush=True)

    meta = {
        "dataset": "PlantVillage (spMohanty/PlantVillage-Dataset)",
        "license": "CC0 / Public Domain research dataset",
        "deduplication": "SHA-256 unique bytes enforced across all splits",
        "split_ratio": "70% train / 15% val / 15% test (stratified per class)",
        "seed": SEED,
        "classes": SELECTED_CLASSES,
        "counts": manifest,
        "total_images": sum(sum(v.values()) for v in manifest.values()),
    }
    (DATA_DIR / "manifest.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"\nDONE! Total unique images saved: {meta['total_images']}", flush=True)


if __name__ == "__main__":
    main()
