"""
Trains a PyTorch MobileNetV3-Small transfer-learning classifier on the leak-free
PlantVillage train/val/test split and records genuine held-out test metrics:
accuracy, precision, recall, F1-score, per-class report, and confusion matrix.
"""

from __future__ import annotations

import json
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    precision_recall_fscore_support,
)
from torch.utils.data import DataLoader
from torchvision import datasets, models, transforms

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data" / "plantvillage_split"
ARTIFACTS_DIR = BASE_DIR / "artifacts"
MODEL_PATH = ARTIFACTS_DIR / "crop_classifier.pt"
METRICS_PATH = ARTIFACTS_DIR / "metrics.json"

IMAGE_SIZE = 224
BATCH_SIZE = 32
EPOCHS = 6
LEARNING_RATE = 1e-3
SEED = 42


def pretty_label(raw: str) -> dict[str, str]:
    crop_part, _, condition_part = raw.partition("___")
    crop = (
        crop_part.replace("_(maize)", " (Maize)")
        .replace(",_bell", " Bell")
        .replace("_", " ")
        .strip()
    )
    condition = condition_part.replace("_", " ").strip()
    is_healthy = condition.lower() == "healthy"
    return {
        "raw": raw,
        "crop": crop,
        "condition": "Healthy" if is_healthy else condition.title(),
        "is_healthy": "true" if is_healthy else "false",
    }


def main() -> None:
    torch.manual_seed(SEED)
    np.random.seed(SEED)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Training on device: {device}", flush=True)

    mean = [0.485, 0.456, 0.406]
    std = [0.229, 0.224, 0.225]

    train_tfms = transforms.Compose(
        [
            transforms.Resize((IMAGE_SIZE, IMAGE_SIZE)),
            transforms.RandomHorizontalFlip(),
            transforms.RandomRotation(15),
            transforms.ColorJitter(brightness=0.15, contrast=0.15, saturation=0.1),
            transforms.ToTensor(),
            transforms.Normalize(mean, std),
        ]
    )
    eval_tfms = transforms.Compose(
        [
            transforms.Resize((IMAGE_SIZE, IMAGE_SIZE)),
            transforms.ToTensor(),
            transforms.Normalize(mean, std),
        ]
    )

    train_ds = datasets.ImageFolder(DATA_DIR / "train", transform=train_tfms)
    val_ds = datasets.ImageFolder(DATA_DIR / "val", transform=eval_tfms)
    test_ds = datasets.ImageFolder(DATA_DIR / "test", transform=eval_tfms)

    classes = train_ds.classes
    num_classes = len(classes)
    print(
        f"Loaded splits -> train: {len(train_ds)}, val: {len(val_ds)}, test: {len(test_ds)}, classes: {num_classes}",
        flush=True,
    )

    train_loader = DataLoader(train_ds, batch_size=BATCH_SIZE, shuffle=True, num_workers=0)
    val_loader = DataLoader(val_ds, batch_size=BATCH_SIZE, shuffle=False, num_workers=0)
    test_loader = DataLoader(test_ds, batch_size=BATCH_SIZE, shuffle=False, num_workers=0)

    # Pretrained MobileNetV3-Small backbone
    model = models.mobilenet_v3_small(weights=models.MobileNet_V3_Small_Weights.DEFAULT)
    # Freeze early feature layers for fast, well-regularized CPU transfer learning
    for param in model.features[:-3].parameters():
        param.requires_grad = False

    in_features = model.classifier[3].in_features
    model.classifier[3] = nn.Linear(in_features, num_classes)
    model = model.to(device)

    criterion = nn.CrossEntropyLoss()
    optimizer = torch.optim.AdamW(
        [p for p in model.parameters() if p.requires_grad],
        lr=LEARNING_RATE,
        weight_decay=1e-4,
    )
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=EPOCHS)

    best_val_acc = 0.0
    best_state = None
    history: list[dict] = []
    start_time = time.time()

    for epoch in range(1, EPOCHS + 1):
        model.train()
        running_loss = 0.0
        correct = 0
        total = 0

        for images, labels in train_loader:
            images, labels = images.to(device), labels.to(device)
            optimizer.zero_grad()
            outputs = model(images)
            loss = criterion(outputs, labels)
            loss.backward()
            optimizer.step()

            running_loss += loss.item() * images.size(0)
            preds = outputs.argmax(dim=1)
            correct += (preds == labels).sum().item()
            total += labels.size(0)

        scheduler.step()
        train_loss = running_loss / max(1, total)
        train_acc = correct / max(1, total)

        # Validation
        model.eval()
        val_preds: list[int] = []
        val_true: list[int] = []
        with torch.no_grad():
            for images, labels in val_loader:
                images = images.to(device)
                outputs = model(images)
                val_preds.extend(outputs.argmax(dim=1).cpu().tolist())
                val_true.extend(labels.tolist())

        val_acc = accuracy_score(val_true, val_preds)
        history.append(
            {
                "epoch": epoch,
                "train_loss": round(train_loss, 4),
                "train_accuracy": round(train_acc, 4),
                "val_accuracy": round(val_acc, 4),
            }
        )
        print(
            f"Epoch {epoch}/{EPOCHS} | train_loss={train_loss:.4f} | train_acc={train_acc:.4f} | val_acc={val_acc:.4f}",
            flush=True,
        )

        if val_acc >= best_val_acc:
            best_val_acc = val_acc
            best_state = {k: v.cpu().clone() for k, v in model.state_dict().items()}

    # Load best validation checkpoint and evaluate strictly once on held-out TEST set
    if best_state is not None:
        model.load_state_dict(best_state)
    model.eval()

    test_preds: list[int] = []
    test_true: list[int] = []
    with torch.no_grad():
        for images, labels in test_loader:
            images = images.to(device)
            outputs = model(images)
            test_preds.extend(outputs.argmax(dim=1).cpu().tolist())
            test_true.extend(labels.tolist())

    acc = accuracy_score(test_true, test_preds)
    prec_m, rec_m, f1_m, _ = precision_recall_fscore_support(
        test_true, test_preds, average="macro", zero_division=0
    )
    prec_w, rec_w, f1_w, _ = precision_recall_fscore_support(
        test_true, test_preds, average="weighted", zero_division=0
    )
    cm = confusion_matrix(test_true, test_preds).tolist()
    per_class = classification_report(
        test_true, test_preds, target_names=classes, output_dict=True, zero_division=0
    )

    train_seconds = round(time.time() - start_time, 1)

    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    torch.save(
        {
            "architecture": "mobilenet_v3_small",
            "state_dict": model.state_dict(),
            "classes": classes,
            "class_metadata": [pretty_label(c) for c in classes],
            "image_size": IMAGE_SIZE,
            "norm_mean": mean,
            "norm_std": std,
        },
        MODEL_PATH,
    )

    metrics = {
        "model_architecture": "MobileNetV3-Small (ImageNet pretrained, fine-tuned)",
        "dataset": "PlantVillage (spMohanty/PlantVillage-Dataset)",
        "num_classes": num_classes,
        "classes": classes,
        "splits": {
            "train": len(train_ds),
            "val": len(val_ds),
            "test": len(test_ds),
        },
        "training": {
            "device": str(device),
            "epochs": EPOCHS,
            "batch_size": BATCH_SIZE,
            "learning_rate": LEARNING_RATE,
            "duration_seconds": train_seconds,
            "seed": SEED,
            "history": history,
        },
        "test_metrics": {
            "accuracy": round(float(acc), 4),
            "precision_macro": round(float(prec_m), 4),
            "recall_macro": round(float(rec_m), 4),
            "f1_macro": round(float(f1_m), 4),
            "precision_weighted": round(float(prec_w), 4),
            "recall_weighted": round(float(rec_w), 4),
            "f1_weighted": round(float(f1_w), 4),
        },
        "confusion_matrix": cm,
        "per_class_metrics": {
            cls: {
                "precision": round(float(per_class[cls]["precision"]), 4),
                "recall": round(float(per_class[cls]["recall"]), 4),
                "f1_score": round(float(per_class[cls]["f1-score"]), 4),
                "support": int(per_class[cls]["support"]),
            }
            for cls in classes
        },
        "data_leakage_prevention": [
            "SHA-256 byte-level deduplication performed across all classes before splitting.",
            "Deterministic stratified 70/15/15 split created prior to data augmentation.",
            "Random augmentations applied only to the training split.",
            "Test metrics evaluated once using the best validation checkpoint.",
        ],
        "limitations": [
            "Trained on 12 PlantVillage classes (Corn/Maize, Bell Pepper, Potato, Tomato); crops outside these classes (e.g. Wheat, Rice, Cotton) will yield out-of-distribution predictions.",
            "PlantVillage images feature mostly single leaves on uniform lab backgrounds; field photos with clutter, shadows, or multiple overlapping leaves can reduce real-world accuracy.",
            "No dedicated pest-species object-detection dataset is included in this checkpoint; pest indicators are reported as visual anomaly screening only.",
            "Always confirm critical treatment decisions with a qualified local agronomist.",
        ],
    }
    METRICS_PATH.write_text(json.dumps(metrics, indent=2), encoding="utf-8")

    print("\n=== HELD-OUT TEST METRICS ===", flush=True)
    print(json.dumps(metrics["test_metrics"], indent=2), flush=True)
    print(f"Saved model -> {MODEL_PATH}", flush=True)
    print(f"Saved metrics -> {METRICS_PATH}", flush=True)


if __name__ == "__main__":
    main()
