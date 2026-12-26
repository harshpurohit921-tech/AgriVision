"""
AgriVision — Model A Training & Evaluation Script (Candidate Only, NEVER overwrites production).

Architecture: MobileNetV3-Small (ImageNet pretrained, binary head: 0=healthy, 1=damaged_or_diseased)
Dataset:      artifacts/plantdoc_clean_manifest.csv (2,486 unique images, 0 cross-split dHash leaks)
Works on:     Google Colab T4 GPU (CUDA) or local CPU.

Outputs (saved strictly to artifacts/model_a_candidate/):
  - model_a_best.pt          (best validation F1 checkpoint)
  - evaluation_report.json   (precision, recall, F1, confusion matrix, healthy FPR, per-class metrics, CPU latency)
  - training_history.json    (per-epoch train/val loss, acc, F1)
"""

from __future__ import annotations

import argparse
import csv
import json
import random
import time
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from PIL import Image
from sklearn.metrics import classification_report, confusion_matrix, precision_recall_fscore_support
from torch.utils.data import DataLoader, Dataset
from torchvision import models, transforms

BASE_DIR = Path(__file__).resolve().parent
MANIFEST_PATH = BASE_DIR / "artifacts" / "plantdoc_clean_manifest.csv"
OUT_DIR = BASE_DIR / "artifacts" / "model_a_candidate"
SEED = 42


def seed_everything(seed: int = SEED) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


class ManifestDataset(Dataset):
    def __init__(self, rows: list[dict], transform) -> None:
        self.rows = rows
        self.transform = transform

    def __len__(self) -> int:
        return len(self.rows)

    def __getitem__(self, idx: int):
        r = self.rows[idx]
        with Image.open(r["path"]) as im:
            rgb = im.convert("RGB")
            x = self.transform(rgb)
        y = 0 if r["binary_label"] == "healthy" else 1
        return x, y, r["class_name"], r["path"]


def build_model_a(pretrained: bool = True) -> nn.Module:
    weights = models.MobileNet_V3_Small_Weights.DEFAULT if pretrained else None
    model = models.mobilenet_v3_small(weights=weights)
    in_f = model.classifier[3].in_features
    model.classifier[3] = nn.Linear(in_f, 2)  # 0 = healthy, 1 = damaged_or_diseased
    return model


def verify_label_mappings(rows: list[dict]) -> dict:
    mapping: dict[str, set[str]] = defaultdict(set)
    for r in rows:
        mapping[r["class_name"]].add(r["binary_label"])
    conflicts = {k: sorted(v) for k, v in mapping.items() if len(v) > 1}
    healthy_classes = sorted(k for k, v in mapping.items() if v == {"healthy"})
    damaged_classes = sorted(k for k, v in mapping.items() if v == {"damaged"})
    return {
        "healthy_classes": healthy_classes,
        "damaged_or_diseased_classes": damaged_classes,
        "mapping_conflicts": conflicts,
    }


def evaluate_loader(model: nn.Module, loader: DataLoader, device: torch.device):
    model.eval()
    ys, ps, prob_dmg, cls_names = [], [], [], []
    with torch.no_grad():
        for xb, yb, cnames, _ in loader:
            xb = xb.to(device)
            logits = model(xb)
            probs = torch.softmax(logits, dim=1)
            ys.extend(yb.tolist())
            ps.extend(probs.argmax(dim=1).cpu().tolist())
            prob_dmg.extend(probs[:, 1].cpu().tolist())
            cls_names.extend(list(cnames))
    return np.array(ys), np.array(ps), np.array(prob_dmg), cls_names


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--manifest", type=str, default=str(MANIFEST_PATH))
    parser.add_argument("--epochs", type=int, default=8)
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--lr", type=float, default=3e-4)
    parser.add_argument("--verify-only", action="store_true")
    parser.add_argument("--failure-dir", type=str, default=None, help="Optional dir with 3 real failure PNGs to evaluate.")
    args = parser.parse_args()

    seed_everything(SEED)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    rows = list(csv.DictReader(Path(args.manifest).open(encoding="utf-8")))
    label_check = verify_label_mappings(rows)
    print("LABEL MAPPING VERIFICATION:")
    print(f"  Healthy classes ({len(label_check['healthy_classes'])}):", label_check["healthy_classes"])
    print(f"  Damaged/diseased classes ({len(label_check['damaged_or_diseased_classes'])}):", label_check["damaged_or_diseased_classes"])
    print(f"  Conflicts:", label_check["mapping_conflicts"])
    assert not label_check["mapping_conflicts"], "Binary mapping conflict detected!"
    if args.verify_only:
        return

    tr_rows = [r for r in rows if r["split"] == "train"]
    va_rows = [r for r in rows if r["split"] == "val"]
    te_rows = [r for r in rows if r["split"] == "test"]

    train_tf = transforms.Compose([
        transforms.RandomResizedCrop(224, scale=(0.65, 1.0)),
        transforms.RandomHorizontalFlip(),
        transforms.RandomVerticalFlip(),
        transforms.ColorJitter(brightness=0.35, contrast=0.3, saturation=0.3, hue=0.05),
        transforms.ToTensor(),
        transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
    ])
    eval_tf = transforms.Compose([
        transforms.Resize((224, 224)),
        transforms.ToTensor(),
        transforms.Normalize([0.485, 0.456, 0.406], [0.229, 0.224, 0.225]),
    ])

    tr_loader = DataLoader(ManifestDataset(tr_rows, train_tf), batch_size=args.batch_size, shuffle=True, num_workers=0)
    va_loader = DataLoader(ManifestDataset(va_rows, eval_tf), batch_size=args.batch_size, shuffle=False, num_workers=0)
    te_loader = DataLoader(ManifestDataset(te_rows, eval_tf), batch_size=args.batch_size, shuffle=False, num_workers=0)

    tr_counts = Counter(r["binary_label"] for r in tr_rows)
    w_h = len(tr_rows) / (2.0 * max(1, tr_counts["healthy"]))
    w_d = len(tr_rows) / (2.0 * max(1, tr_counts["damaged"]))
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"\nTraining Model A on {device} | train={len(tr_rows)} val={len(va_rows)} test={len(te_rows)} | weights=[{w_h:.3f}, {w_d:.3f}]")

    model = build_model_a(pretrained=True).to(device)
    criterion = nn.CrossEntropyLoss(weight=torch.tensor([w_h, w_d], dtype=torch.float32, device=device))
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=args.epochs)

    best_f1 = -1.0
    history: list[dict] = []
    best_path = OUT_DIR / "model_a_best.pt"

    for epoch in range(1, args.epochs + 1):
        t0 = time.time()
        model.train()
        running_loss = 0.0
        for xb, yb, _, _ in tr_loader:
            xb, yb = xb.to(device), yb.to(device)
            optimizer.zero_grad()
            loss = criterion(model(xb), yb)
            loss.backward()
            optimizer.step()
            running_loss += float(loss.item()) * len(yb)
        scheduler.step()
        tr_loss = running_loss / max(1, len(tr_rows))

        vy, vp, _, _ = evaluate_loader(model, va_loader, device)
        v_prec, v_rec, v_f1, _ = precision_recall_fscore_support(vy, vp, average="macro", zero_division=0)
        v_acc = float((vy == vp).mean())
        row_log = {
            "epoch": epoch,
            "train_loss": round(tr_loss, 4),
            "val_acc": round(v_acc, 4),
            "val_f1_macro": round(float(v_f1), 4),
            "seconds": round(time.time() - t0, 1),
        }
        history.append(row_log)
        print(f"  Epoch {epoch}/{args.epochs} | loss={tr_loss:.4f} | val_acc={v_acc:.4f} | val_f1={v_f1:.4f} | {row_log['seconds']}s")
        if v_f1 > best_f1:
            best_f1 = float(v_f1)
            torch.save({"state_dict": model.state_dict(), "epoch": epoch, "val_f1_macro": best_f1, "seed": SEED}, best_path)

    # Evaluate BEST checkpoint on untouched test set
    ckpt = torch.load(best_path, map_location=device)
    model.load_state_dict(ckpt["state_dict"])
    ty, tp, tprobs, tcls = evaluate_loader(model, te_loader, device)
    prec, rec, f1, _ = precision_recall_fscore_support(ty, tp, average="macro", zero_division=0)
    cm = confusion_matrix(ty, tp, labels=[0, 1]).tolist()
    healthy_mask = (ty == 0)
    healthy_fpr = float((tp[healthy_mask] == 1).mean()) if healthy_mask.any() else None

    per_class: dict[str, dict] = {}
    for cn in sorted(set(tcls)):
        idxs = [i for i, c in enumerate(tcls) if c == cn]
        sub_y = ty[idxs]
        sub_p = tp[idxs]
        per_class[cn] = {
            "count": len(idxs),
            "binary_label": "healthy" if sub_y[0] == 0 else "damaged",
            "accuracy": round(float((sub_y == sub_p).mean()), 4),
        }

    # Measure CPU single-image latency
    cpu_model = build_model_a(pretrained=False).cpu().eval()
    cpu_model.load_state_dict(torch.load(best_path, map_location="cpu")["state_dict"])
    dummy = torch.randn(1, 3, 224, 224)
    for _ in range(3):
        with torch.no_grad():
            cpu_model(dummy)
    lat_ms = []
    for _ in range(15):
        ts = time.time()
        with torch.no_grad():
            cpu_model(dummy)
        lat_ms.append((time.time() - ts) * 1000.0)

    failure_results: list[dict] = []
    if args.failure_dir:
        fdir = Path(args.failure_dir)
        for p in sorted(fdir.glob("*_original_oriented_uri.png")):
            with Image.open(p) as im:
                x = eval_tf(im.convert("RGB")).unsqueeze(0)
            with torch.no_grad():
                probs = torch.softmax(cpu_model(x), dim=1)[0].tolist()
            failure_results.append({
                "file": p.name,
                "prob_healthy": round(probs[0], 4),
                "prob_damaged_or_diseased": round(probs[1], 4),
                "predicted": "healthy" if probs[0] >= probs[1] else "damaged_or_diseased",
            })

    report = {
        "model": "MobileNetV3-Small (binary: 0=healthy, 1=damaged_or_diseased)",
        "device_trained": str(device),
        "manifest": str(args.manifest),
        "seed": SEED,
        "best_epoch": ckpt["epoch"],
        "test_metrics": {
            "accuracy": round(float((ty == tp).mean()), 4),
            "precision_macro": round(float(prec), 4),
            "recall_macro": round(float(rec), 4),
            "f1_macro": round(float(f1), 4),
            "healthy_false_positive_rate": round(healthy_fpr, 4) if healthy_fpr is not None else None,
            "confusion_matrix_labels": ["healthy", "damaged_or_diseased"],
            "confusion_matrix": cm,
        },
        "cpu_latency_ms": {
            "p50": round(float(np.percentile(lat_ms, 50)), 2),
            "p95": round(float(np.percentile(lat_ms, 95)), 2),
        },
        "label_verification": label_check,
        "per_class_test": per_class,
        "failure_images_eval": failure_results,
    }
    (OUT_DIR / "training_history.json").write_text(json.dumps(history, indent=2), encoding="utf-8")
    (OUT_DIR / "evaluation_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print("\nFINAL TEST METRICS:")
    print(json.dumps(report["test_metrics"], indent=2))
    print("CPU latency ms:", report["cpu_latency_ms"])
    if failure_results:
        print("REAL FAILURE IMAGES:", json.dumps(failure_results, indent=2))


if __name__ == "__main__":
    main()
