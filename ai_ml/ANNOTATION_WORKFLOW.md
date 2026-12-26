# AgriVision — Verified Pixel-Level Damage Annotation Workflow

> **Rule:** Never generate synthetic/auto-thresholded masks and treat them as ground truth. Every mask used to train or evaluate **Model B (U-Net / SegFormer / YOLOv8-Seg)** must be manually reviewed and verified on the original outdoor photograph.

## 1. Required Directory Layout
```text
AgriVision/ai_ml/data/damage_seg/
├── images/
│   ├── leaf_001.jpg          # Real outdoor damaged leaf
│   └── healthy_neg_001.jpg   # Hard-negative healthy leaf (sunlight, red soil, shadow, dew)
└── masks/
    ├── leaf_001.png          # Single-channel PNG: 0 = healthy/bg, 255 = real hole/lesion/damage
    └── healthy_neg_001.png   # ALL-ZERO PNG (same H×W as healthy_neg_001.jpg)
```

## 2. Recommended Free Annotation Tools
- **CVAT (local or cloud):** Polygon tool → export `Segmentation mask 1.1` PNGs.
- **Label Studio:** Brush/Polygon labeling interface → export binary PNG masks.
- **Roboflow:** Polygon labeling → export `PNG Mask Semantic Segmentation`.

## 3. Annotation Classes & Rules
- **Label `255` (Damage):** Only clearly visible genuine physical chew-through holes, necrotic brown/black lesions, fungal rust pustules, and true disease yellowing patches **inside the leaf blade**.
- **Label `0` (Healthy / Background):**
  - All non-leaf background (sky, red mountains, soil, buildings, clothing, stems)
  - Specular water droplets & sun reflections
  - Cast shadows & warm yellow sunlight
  - Natural leaf veins & edge variation

## 4. Quality Gate Before Training
Run:
```bash
python AgriVision/ai_ml/prepare_datasets.py --validate-masks AgriVision/ai_ml/data/damage_seg
```
- Require **0** missing masks.
- Spot-check `10%` of masks overlaid on original photos by a second reviewer.
- Split `train / val / test` by **plant / field / capture session** (never put burst shots of the same leaf in both train and test).
