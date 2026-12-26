# AgriVision — Dataset Inventory, Licenses & Training Plan

> **Important:** Production models (`artifacts/crop_classifier.pt` and `engines/image_engine.py`) are **NOT** replaced until new models beat the measured baseline on the exact same held-out outdoor test set.

## 1. Local Dataset Inventory (Verified On Disk)
| Dataset | Splits / Counts | Annotation Type | License | Status |
| --- | --- | --- | --- | --- |
| **PlantVillage (4 crops, 12 classes)** | `840` train / `180` val / `180` test (`70/15/15` per class) | Image-level class labels | CC0 / Public Domain | **On disk** |
| **OOD Eval (8 unseen PlantVillage classes)** | `120` images (`15` per class) | Image-level class labels | CC0 / Public Domain | **On disk** |
| **PlantDoc** | `~2,598` real outdoor field images | Image-level + bounding boxes | CC BY 4.0 | **Ready to acquire in Colab** |
| **Pixel-level damage masks (PlantSeg / custom AgriVision set)** | Target: `>= 500` masked images + `>= 200` hard-negative healthy leaves (all-zero masks) | Binary pixel masks (`0` healthy/bg, `255` damage/hole) | Verify per dataset | **Not yet on disk** |

## 2. Hard Negatives Required
- Healthy leaves under direct sunlight & warm yellow illumination
- Healthy leaves with cast shadows, reflections, and water droplets
- Healthy leaves against red mountains, terracotta soil, buildings, and clothing
- Natural leaf color variations, veins, and senescent edges

## 3. Data-Leakage Prevention
- Split `train / val / test` by **source dataset / plant / capture session**, never random duplicate frames.
- Run `python prepare_datasets.py --audit-local` to verify **0** SHA-256 duplicates across splits.

## 4. Measured Production Baseline (To Beat)
- **PlantVillage lab test accuracy (`crop_classifier.pt`):** `97.22%`
- **OOD rejection (`ood_profile.pt`):** `89.17%` (`120` unseen PlantVillage leaves)
- **Real PlantVillage healthy CV FPR (`40` held-out images):** **`7.5%` (`3/40`)**
- **Local CV single-image latency (CPU, warm):** **`0.13–0.15 s`** (`<= 6.0 s` target)

## 5. Reproducible GPU Training
- Run [`train_colab.ipynb`](train_colab.ipynb) on Google Colab (T4 GPU).
- Validate mask directory locally first with `python prepare_datasets.py --validate-masks <dir>`.
- Promote `model_a_healthy_damaged.pt` + `model_b_damage_unet.pt` **only** after verifying lower healthy FPR, higher hole/lesion recall, measured IoU/Dice, and `<= 6.0 s` CPU inference.
