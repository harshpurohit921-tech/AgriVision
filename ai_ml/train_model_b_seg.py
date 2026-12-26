"""
AgriVision — Model B: Dedicated Pixel-Level Leaf-Damage Segmentation Trainer & Release-Gate Evaluator.

Uses pure PyTorch (UNet-Lite, binary 0=healthy/background, 1=real hole/lesion/damage).
NEVER fabricates ground-truth masks.
NEVER modifies or replaces production `crop_classifier.pt`.

Required dataset layout:
  AgriVision/ai_ml/data/damage_seg/
    images/*.{png,jpg,jpeg,webp}
    masks/*.png   # single-channel 8-bit grayscale PNG (mode='L'), values strictly {0, 255}

Usage:
  # 1. Check dataset readiness & exact blocker report:
  python AgriVision/ai_ml/train_model_b_seg.py --check-ready

  # 2. Train candidate (once manual positive + negative masks are ready):
  python AgriVision/ai_ml/train_model_b_seg.py --epochs 30 --img-size 384 --batch-size 4
"""

from __future__ import annotations

import argparse
import json
import random
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image
import torch
import torch.nn as nn
import torch.nn.functional as F
from torch.utils.data import DataLoader, Dataset

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data" / "damage_seg"
OUT_DIR = BASE_DIR / "artifacts" / "model_b_candidate"
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp"}


def discover_verified_pairs(data_dir: Path) -> tuple[list[tuple[Path, Path, bool]], list[str]]:
    """Returns ([(img_path, mask_path, has_damage_pixels), ...], missing_mask_names)."""
    img_dir = data_dir / "images"
    mask_dir = data_dir / "masks"
    if not img_dir.exists() or not mask_dir.exists():
        return [], ["<missing images/ or masks/ directory>"]

    pairs: list[tuple[Path, Path, bool]] = []
    missing: list[str] = []
    for img_path in sorted(p for p in img_dir.iterdir() if p.suffix.lower() in IMAGE_EXTS):
        mask_path = mask_dir / f"{img_path.stem}.png"
        if not mask_path.exists():
            missing.append(img_path.name)
            continue
        with Image.open(img_path) as im:
            iw, ih = im.size
        with Image.open(mask_path) as mm:
            if mm.mode != "L":
                raise ValueError(f"{mask_path.name}: expected mode='L', got '{mm.mode}'")
            if mm.size != (iw, ih):
                raise ValueError(f"{mask_path.name}: size {mm.size} != image size {(iw, ih)}")
            arr = np.array(mm)
            uniq = set(int(v) for v in np.unique(arr))
            if not uniq.issubset({0, 255}):
                raise ValueError(f"{mask_path.name}: expected strictly binary values {{0, 255}}, got {sorted(uniq)}")
            has_damage = bool(np.count_nonzero(arr) > 0)
        pairs.append((img_path, mask_path, has_damage))
    return pairs, missing


def check_readiness(data_dir: Path) -> dict[str, Any]:
    pairs, missing = discover_verified_pairs(data_dir)
    pos_count = sum(1 for _, _, pos in pairs if pos)
    neg_count = sum(1 for _, _, pos in pairs if not pos)
    blockers: list[str] = []
    if missing:
        blockers.append(f"{len(missing)} image(s) missing manual binary mask: {missing}")
    if pos_count < 10:
        blockers.append(
            f"Only {pos_count} manually annotated positive (damaged) image(s) present; "
            f"need at least 10+ (recommended 100+) independent annotated damaged field images to generalize."
        )
    if neg_count < 10:
        blockers.append(
            f"Only {neg_count} manually annotated negative (healthy) image(s) present; "
            f"need at least 10+ (recommended 100+) independent healthy outdoor/wet/shadowed images."
        )
    return {
        "ready_for_training": len(blockers) == 0,
        "data_dir": str(data_dir),
        "total_images_with_masks": len(pairs),
        "positive_damaged_masks": pos_count,
        "negative_healthy_masks": neg_count,
        "missing_masks_count": len(missing),
        "missing_masks": missing,
        "blockers": blockers,
    }


class ConvBlock(nn.Module):
    def __init__(self, in_c: int, out_c: int) -> None:
        super().__init__()
        self.net = nn.Sequential(
            nn.Conv2d(in_c, out_c, 3, padding=1, bias=False),
            nn.BatchNorm2d(out_c),
            nn.ReLU(inplace=True),
            nn.Conv2d(out_c, out_c, 3, padding=1, bias=False),
            nn.BatchNorm2d(out_c),
            nn.ReLU(inplace=True),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.net(x)


class UNetLite(nn.Module):
    """Lightweight binary segmentation network (CPU-friendly for inference, T4-friendly for training)."""

    def __init__(self, base: int = 24) -> None:
        super().__init__()
        self.enc1 = ConvBlock(3, base)
        self.enc2 = ConvBlock(base, base * 2)
        self.enc3 = ConvBlock(base * 2, base * 4)
        self.bottleneck = ConvBlock(base * 4, base * 8)
        self.up3 = nn.ConvTranspose2d(base * 8, base * 4, 2, stride=2)
        self.dec3 = ConvBlock(base * 8, base * 4)
        self.up2 = nn.ConvTranspose2d(base * 4, base * 2, 2, stride=2)
        self.dec2 = ConvBlock(base * 4, base * 2)
        self.up1 = nn.ConvTranspose2d(base * 2, base, 2, stride=2)
        self.dec1 = ConvBlock(base * 2, base)
        self.head = nn.Conv2d(base, 1, 1)

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        e1 = self.enc1(x)
        e2 = self.enc2(F.max_pool2d(e1, 2))
        e3 = self.enc3(F.max_pool2d(e2, 2))
        b = self.bottleneck(F.max_pool2d(e3, 2))
        d3 = self.dec3(torch.cat([self.up3(b), e3], dim=1))
        d2 = self.dec2(torch.cat([self.up2(d3), e2], dim=1))
        d1 = self.dec1(torch.cat([self.up1(d2), e1], dim=1))
        return self.head(d1)


class DamageSegDataset(Dataset):
    def __init__(self, pairs: list[tuple[Path, Path, bool]], img_size: int = 384, augment: bool = False) -> None:
        self.pairs = pairs
        self.img_size = img_size
        self.augment = augment

    def __len__(self) -> int:
        return len(self.pairs)

    def __getitem__(self, idx: int) -> tuple[torch.Tensor, torch.Tensor, str]:
        img_path, mask_path, _ = self.pairs[idx]
        im = Image.open(img_path).convert("RGB").resize((self.img_size, self.img_size), Image.Resampling.BILINEAR)
        mm = Image.open(mask_path).convert("L").resize((self.img_size, self.img_size), Image.Resampling.NEAREST)
        if self.augment and random.random() < 0.5:
            im = im.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
            mm = mm.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        if self.augment and random.random() < 0.5:
            im = im.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
            mm = mm.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
        img_t = torch.from_numpy(np.array(im, dtype=np.float32) / 255.0).permute(2, 0, 1)
        mask_t = torch.from_numpy((np.array(mm, dtype=np.float32) > 127.0).astype(np.float32)).unsqueeze(0)
        return img_t, mask_t, img_path.name


def bce_dice_loss(logits: torch.Tensor, targets: torch.Tensor) -> torch.Tensor:
    bce = F.binary_cross_entropy_with_logits(logits, targets)
    probs = torch.sigmoid(logits)
    inter = (probs * targets).sum(dim=(1, 2, 3))
    denom = probs.sum(dim=(1, 2, 3)) + targets.sum(dim=(1, 2, 3)) + 1e-6
    dice = 1.0 - (2.0 * inter + 1e-6) / denom
    return bce + dice.mean()


def compute_pixel_metrics(pred_bin: np.ndarray, gt_bin: np.ndarray) -> dict[str, float]:
    tp = int(np.logical_and(pred_bin == 1, gt_bin == 1).sum())
    fp = int(np.logical_and(pred_bin == 1, gt_bin == 0).sum())
    fn = int(np.logical_and(pred_bin == 0, gt_bin == 1).sum())
    precision = tp / (tp + fp) if (tp + fp) > 0 else (1.0 if fn == 0 else 0.0)
    recall = tp / (tp + fn) if (tp + fn) > 0 else 1.0
    dice = (2 * tp) / (2 * tp + fp + fn) if (2 * tp + fp + fn) > 0 else 1.0
    iou = tp / (tp + fp + fn) if (tp + fp + fn) > 0 else 1.0
    return {
        "tp": tp,
        "fp": fp,
        "fn": fn,
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "dice": round(dice, 4),
        "iou": round(iou, 4),
    }


def evaluate(model: nn.Module, loader: DataLoader, device: torch.device, thr: float = 0.5) -> dict[str, Any]:
    model.eval()
    per_image: list[dict[str, Any]] = []
    tot_tp = tot_fp = tot_fn = 0
    healthy_count = healthy_fp_imgs = 0
    with torch.no_grad():
        for imgs, masks, names in loader:
            probs = torch.sigmoid(model(imgs.to(device))).cpu().numpy()
            gts = masks.numpy()
            for i in range(imgs.shape[0]):
                pb = (probs[i, 0] >= thr).astype(np.uint8)
                gb = (gts[i, 0] >= 0.5).astype(np.uint8)
                m = compute_pixel_metrics(pb, gb)
                is_healthy = int(gb.sum()) == 0
                if is_healthy:
                    healthy_count += 1
                    if int(pb.sum()) > 0:
                        healthy_fp_imgs += 1
                tot_tp += m["tp"]
                tot_fp += m["fp"]
                tot_fn += m["fn"]
                per_image.append({"file": names[i], "is_healthy_gt": is_healthy, **m})
    prec = tot_tp / (tot_tp + tot_fp) if (tot_tp + tot_fp) > 0 else 0.0
    rec = tot_tp / (tot_tp + tot_fn) if (tot_tp + tot_fn) > 0 else 0.0
    dice = (2 * tot_tp) / (2 * tot_tp + tot_fp + tot_fn) if (2 * tot_tp + tot_fp + tot_fn) > 0 else 0.0
    iou = tot_tp / (tot_tp + tot_fp + tot_fn) if (tot_tp + tot_fp + tot_fn) > 0 else 0.0
    return {
        "pixel_precision": round(prec, 4),
        "pixel_recall": round(rec, 4),
        "pixel_dice": round(dice, 4),
        "pixel_iou": round(iou, 4),
        "healthy_images_tested": healthy_count,
        "healthy_images_false_positive": healthy_fp_imgs,
        "healthy_fpr": round(healthy_fp_imgs / healthy_count, 4) if healthy_count > 0 else None,
        "per_image": per_image,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", type=Path, default=DATA_DIR)
    parser.add_argument("--check-ready", action="store_true")
    parser.add_argument("--epochs", type=int, default=30)
    parser.add_argument("--batch-size", type=int, default=4)
    parser.add_argument("--img-size", type=int, default=384)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    status = check_readiness(args.data_dir)
    if args.check_ready or not status["ready_for_training"]:
        print(json.dumps(status, indent=2))
        if not status["ready_for_training"] and not args.check_ready:
            raise SystemExit("BLOCKED: dataset is not ready for real Model B segmentation training.")
        return

    random.seed(args.seed)
    np.random.seed(args.seed)
    torch.manual_seed(args.seed)

    pairs, _ = discover_verified_pairs(args.data_dir)
    random.shuffle(pairs)
    split_idx = max(1, int(len(pairs) * 0.8))
    train_pairs, val_pairs = pairs[:split_idx], pairs[split_idx:]
    if not val_pairs:
        raise SystemExit("BLOCKED: need enough images for a held-out validation split.")

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    train_loader = DataLoader(DamageSegDataset(train_pairs, args.img_size, augment=True), batch_size=args.batch_size, shuffle=True)
    val_loader = DataLoader(DamageSegDataset(val_pairs, args.img_size, augment=False), batch_size=args.batch_size, shuffle=False)

    model = UNetLite(base=24).to(device)
    opt = torch.optim.AdamW(model.parameters(), lr=1e-3, weight_decay=1e-4)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    best_dice = -1.0
    best_report: dict[str, Any] = {}
    for epoch in range(1, args.epochs + 1):
        model.train()
        total_loss = 0.0
        for imgs, masks, _ in train_loader:
            imgs, masks = imgs.to(device), masks.to(device)
            opt.zero_grad()
            loss = bce_dice_loss(model(imgs), masks)
            loss.backward()
            opt.step()
            total_loss += float(loss.item())
        metrics = evaluate(model, val_loader, device)
        print(
            f"Epoch {epoch:02d}/{args.epochs} | loss={total_loss/len(train_loader):.4f} | "
            f"val_dice={metrics['pixel_dice']:.4f} | val_iou={metrics['pixel_iou']:.4f} | "
            f"healthy_fpr={metrics['healthy_fpr']}"
        )
        if metrics["pixel_dice"] > best_dice:
            best_dice = metrics["pixel_dice"]
            best_report = {"best_epoch": epoch, "device": str(device), **metrics}
            torch.save(model.state_dict(), OUT_DIR / "model_b_unet_lite_best.pt")

    (OUT_DIR / "evaluation_report.json").write_text(json.dumps(best_report, indent=2), encoding="utf-8")
    print(f"\nSaved candidate checkpoint & report to {OUT_DIR}")


if __name__ == "__main__":
    main()
