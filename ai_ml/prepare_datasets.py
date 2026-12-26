"""
AgriVision — Reproducible Dataset Preparation, SHA-256 & Perceptual (dHash) Leakage Audit.

Does NOT modify or overwrite existing production models or PlantVillage splits.
Supports:
  1. Auditing local datasets (PlantVillage, PlantDoc) for exact SHA-256 duplicates
     AND near-duplicate perceptual (dHash, Hamming distance <= 4) cross-split leakage.
  2. Validating a pixel-level mask dataset (PlantSeg / custom AgriVision masks).
  3. Generating a JSON inventory report saved to artifacts/dataset_audit.json.
"""

from __future__ import annotations

import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path

from PIL import Image

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".webp"}


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def dhash64(path: Path) -> int | None:
    """Computes a 64-bit perceptual difference hash (dHash) for near-duplicate detection."""
    try:
        with Image.open(path) as im:
            gray = im.convert("L").resize((9, 8), Image.Resampling.BILINEAR)
            pixels = list(gray.getdata())
        bits = 0
        for row in range(8):
            offset = row * 9
            for col in range(8):
                bits = (bits << 1) | (1 if pixels[offset + col] > pixels[offset + col + 1] else 0)
        return bits
    except Exception:
        return None


def hamming_dist(a: int, b: int) -> int:
    return (a ^ b).bit_count()


def audit_directory_splits(root: Path, check_dhash: bool = True, max_dhash_dist: int = 4) -> dict:
    if not root.exists():
        return {"exists": False, "path": str(root)}

    seen_sha: dict[str, tuple[str, str]] = {}  # digest -> (split, path)
    exact_dups: list[dict] = []
    near_dups: list[dict] = []
    dhash_entries: list[tuple[int, str, str]] = []  # (hash, split, path)
    splits: dict[str, dict[str, int]] = {}
    corrupt_files: list[str] = []

    for split_name in ("train", "val", "test"):
        split_dir = root / split_name
        if not split_dir.exists():
            continue
        cls_counts: Counter[str] = Counter()
        for cls_dir in sorted(d for d in split_dir.iterdir() if d.is_dir()):
            for img in sorted(cls_dir.iterdir()):
                if img.suffix.lower() not in IMAGE_EXTS:
                    continue
                digest = sha256_file(img)
                if digest in seen_sha:
                    prev_split, prev_path = seen_sha[digest]
                    exact_dups.append({
                        "split_a": prev_split,
                        "path_a": prev_path,
                        "split_b": split_name,
                        "path_b": str(img),
                    })
                else:
                    seen_sha[digest] = (split_name, str(img))
                    if check_dhash:
                        dh = dhash64(img)
                        if dh is None:
                            corrupt_files.append(str(img))
                        else:
                            dhash_entries.append((dh, split_name, str(img)))
                cls_counts[cls_dir.name] += 1
        splits[split_name] = dict(cls_counts)

    # Check perceptual near-duplicates ACROSS different splits (leakage risk!)
    cross_split_near_dups = 0
    if check_dhash and len(dhash_entries) <= 4000:
        n = len(dhash_entries)
        for i in range(n):
            hi, si, pi = dhash_entries[i]
            for j in range(i + 1, n):
                hj, sj, pj = dhash_entries[j]
                if si == sj:
                    continue
                if hamming_dist(hi, hj) <= max_dhash_dist:
                    cross_split_near_dups += 1
                    if len(near_dups) < 15:
                        near_dups.append({
                            "split_a": si,
                            "path_a": pi,
                            "split_b": sj,
                            "path_b": pj,
                            "hamming_dist": hamming_dist(hi, hj),
                        })

    total_imgs = sum(sum(c.values()) for c in splits.values())
    return {
        "exists": True,
        "path": str(root),
        "total_images": total_imgs,
        "total_unique_sha256": len(seen_sha),
        "exact_duplicate_count": len(exact_dups),
        "exact_duplicate_sample": exact_dups[:10],
        "cross_split_near_duplicate_count": cross_split_near_dups,
        "cross_split_near_duplicate_sample": near_dups,
        "corrupt_file_count": len(corrupt_files),
        "splits": splits,
    }


def validate_mask_dataset(root: Path) -> dict:
    """
    Validates a pixel-level leaf-damage segmentation dataset layout:
      <root>/images/*.{jpg,png}
      <root>/masks/*.png   (binary: 0 = healthy/background, 255 = hole/lesion/damage)
    """
    img_dir = root / "images"
    mask_dir = root / "masks"
    if not img_dir.exists() or not mask_dir.exists():
        return {"valid": False, "error": "Expected <root>/images and <root>/masks directories."}

    imgs = sorted(p for p in img_dir.iterdir() if p.suffix.lower() in IMAGE_EXTS)
    matched = 0
    missing_masks: list[str] = []
    for img in imgs:
        cand = mask_dir / f"{img.stem}.png"
        if cand.exists():
            matched += 1
        else:
            missing_masks.append(img.name)

    return {
        "valid": len(missing_masks) == 0 and matched > 0,
        "images_count": len(imgs),
        "matched_masks": matched,
        "missing_masks_count": len(missing_masks),
        "missing_sample": missing_masks[:10],
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--audit-local", action="store_true", help="Audit local PlantVillage & PlantDoc datasets.")
    parser.add_argument("--validate-masks", type=str, default=None, help="Validate a pixel-level segmentation mask directory.")
    args = parser.parse_args()

    report: dict = {}
    if args.audit_local:
        report["plantvillage_split"] = audit_directory_splits(DATA_DIR / "plantvillage_split")
        pd_root = DATA_DIR / "plantdoc_clean"
        if not pd_root.exists():
            pd_root = DATA_DIR / "plantdoc"
        if pd_root.exists():
            report["plantdoc"] = audit_directory_splits(pd_root)
    if args.validate_masks:
        report["mask_dataset"] = validate_mask_dataset(Path(args.validate_masks))

    out_path = BASE_DIR / "artifacts" / "dataset_audit.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report, indent=2))
    print(f"\nSaved audit report to {out_path}")


if __name__ == "__main__":
    main()
