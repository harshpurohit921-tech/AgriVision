# AgriVision

**AI-Powered Crop Health Monitoring & Agricultural Intelligence Platform**  
*Global Innovation League / STEM Hackathon — Theme: AI for Humanity*

![Python](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.168-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-Vite_8-61DAFB?logo=react&logoColor=0B192C)
![PyTorch](https://img.shields.io/badge/PyTorch-2.16_CPU-EE4C2C?logo=pytorch&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres_%7C_Auth_%7C_Storage-3ECF8E?logo=supabase&logoColor=white)
![Tests](https://img.shields.io/badge/pytest-22_passing-176B45)

AgriVision is a full-stack crop health monitoring platform that helps farmers, field scouts, and agronomists screen visible plant damage, track farms and GeoJSON field boundaries, inspect live weather and satellite NDVI imagery, and export multilingual PDF diagnostic reports.

---

## Problem & Solution

**Problem:** Smallholder farmers often depend on delayed manual scouting to detect insect chewing damage, lesions, and early crop stress. Many plant-disease classifiers trigger false alarms on real outdoor photos (water droplets, shadows, veins, skies, soil) or guess crop species from weak visual cues.

**Solution:** AgriVision combines **conservative semantic verification** (Google Gemini Vision), **spatial grounding (`box_2d`)**, **pixel-level contour segmentation** (OpenCV), and **calibrated OOD rejection** (MobileNetV3-Small) with real farm context:
- Suppresses false-positive overlays on healthy wet leaves and non-leaf camera scenes.
- Disables automatic crop species guessing — crop names appear only when selected by the farmer.
- Distinguishes true Sentinel-2 NDVI from RGB vegetation proxies (`ExG` / `VARI`).

---

## Key Features

- **4 Crop Scanning Modes:**
  - **Single Image:** Parallel local CV, Stage 1 verification, Stage 2 grounding prefetch, and Stage 3 filled contour polygons.
  - **Multiple Images (up to 10):** SHA-256 deduplication, per-viewpoint analysis under one scan ID, and thumbnail switching.
  - **Video Analysis:** Uniform keyframe extraction, static frame deduplication, and timeline CV breakdown.
  - **Live Camera:** Preview-first workflow with a fast chlorophyll non-leaf gate and aligned SVG contour overlays.
- **Field-Level Landscape Routing:** Wide-field RGB photos route to `field_level_analysis_v1` (sky excluded, RGB proxy metrics, 3×4 spatial grid) instead of leaf-damage detection.
- **My Farm & Interactive Mapping:** Full CRUD for farms, fields, and observations with **Leaflet** GeoJSON polygon boundary drawing and many-to-many `scan_farm_links`.
- **Agricultural Insights:** Live **Open-Meteo** weather, real **Copernicus Sentinel-2 L2A NDVI** (Element 84 Earth Search STAC, 10 m/px B04/B08), soil chemistry records, and report-linked Explainable AI.
- **Multilingual UI & PDF Export:** **13 configured UI languages** (including scoped RTL support for Urdu) and downloadable backend **ReportLab PDF** reports in English, Hindi, and Marathi.

---

## System Architecture

```text
React + TypeScript SPA (Vite 8, Tailwind v4, Leaflet, SWR Cache)
   │  HTTPS + Supabase Bearer JWT
   ▼
FastAPI REST API v1.0.0 (8 routers, 44 domain endpoints, rate limiter, 413 upload guard)
   ├── ai_ml/engines/ (9 engines: PyTorch MobileNetV3, OpenCV, Gemini, NDVI, Weather)
   ├── backend/app/pdf_generator.py (ReportLab 5.2 EN/HI/MR PDF exports)
   ▼
Supabase (PostgreSQL + RLS, Auth /auth/v1/user, Private Storage)
   + Google Gemini Vision API (gemini-3.5-flash-lite)
   + Element 84 Earth Search STAC (Sentinel-2 L2A COGs)
   + Open-Meteo Geocoding & Forecast API
```

---

## Technology Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React, TypeScript, Vite `8.4.5`, Tailwind CSS `4.3.5`, React Router, Leaflet `1.9.4`, Lucide React |
| **Backend** | Python `3.11`, FastAPI `0.168.4`, Uvicorn `0.58.0`, SQLAlchemy `2.1.10`, Psycopg `3.3.11`, Pydantic `2.14.4`, HTTPX `0.29.0` |
| **AI & CV** | PyTorch `2.16.0+cpu`, TorchVision `0.29.2+cpu`, OpenCV Headless `5.1.0.95`, Pillow `13.0.0`, NumPy `2.4.6`, scikit-learn `1.9.1`, `google-genai 3.12.0` |
| **PDF & Data** | ReportLab `5.2.0`, Supabase PostgreSQL (JSONB/ARRAY + RLS), Supabase Storage |
| **External APIs** | Google Gemini Vision, Element 84 Earth Search STAC (Sentinel-2 L2A), Open-Meteo |
| **Deployment** | Docker (`Dockerfile`, CPU-only PyTorch), Render (`render.yaml`), Vercel (`frontend/vercel.json`) |

---

## Project Structure

```text
AgriVision/
├── backend/
│   ├── app/
│   │   ├── main.py              # FastAPI app, CORS, logging, /health & /health/db
│   │   ├── auth.py              # Supabase /auth/v1/user token verifier
│   │   ├── config.py            # Pydantic Settings loader
│   │   ├── models.py            # 8 SQLAlchemy ORM models
│   │   ├── rate_limit.py        # Per-user/IP sliding-window rate limiter
│   │   ├── storage.py           # Private Supabase Storage & signed URL helpers
│   │   ├── pdf_generator.py     # ReportLab EN/HI/MR PDF generator
│   │   └── routers/             # ai, intelligence, farms, fields, scans, reports, observations, profiles
│   ├── tests/                   # pytest suite (22 passing tests)
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── pages/               # Auth, Home, Scan, Analysis, MyFarm, Insights, Reports, CropHealthReport, Profile
│   │   ├── components/          # BottomNav, CVOverlayViewer, FieldBoundaryMapModal, SatelliteNDVIPanel, etc.
│   │   └── lib/                 # api, auth, cache (SWR), farmData, supabase, 13-language i18n
│   ├── vercel.json
│   └── .env.example
├── ai_ml/
│   ├── engines/                 # 9 inference, routing, weather, NDVI & fusion engines
│   └── artifacts/               # crop_classifier.pt, ood_profile.pt, model_a_candidate/
├── database/migrations/         # 001_initial_schema.sql, 002_weather_soil_multimodal.sql, 003_scan_links_and_boundaries.sql
├── Dockerfile
├── .dockerignore
└── render.yaml
```

---

## Local Setup

### Prerequisites
- Python `3.11+`, Node.js `18+`, a Supabase project, and a Google Gemini API key.

### 1. Database Migrations
Run the SQL files in `database/migrations/` (`001` → `002` → `003`) inside your Supabase SQL Editor, and ensure private storage buckets `crop-media` and `reports` exist.

### 2. Backend Setup
```powershell
cd AgriVision/backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env   # Fill in your private credentials
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
Health endpoints: `http://127.0.0.1:8000/health` • `http://127.0.0.1:8000/health/db` • OpenAPI docs: `http://127.0.0.1:8000/docs`

### 3. Frontend Setup
```powershell
cd AgriVision/frontend
npm install
Copy-Item .env.example .env.local   # Fill in public VITE_* values
npm run dev
```
Open `http://localhost:5173`.

### 4. Run Tests & Build
```powershell
# Backend tests (from repository root)
$env:PYTHONPATH = "$(Get-Location)\AgriVision;$(Get-Location)\AgriVision\backend"
AgriVision\backend\.venv\Scripts\pytest AgriVision\backend\tests -q

# Frontend production build
npm --prefix AgriVision/frontend run build
```

---

## Environment Variables (Placeholders Only)

**Backend (`backend/.env` — never commit):**

| Variable | Purpose |
|---|---|
| `APP_ENV` / `DEBUG` | Runtime environment (`production` / `false` in prod) |
| `CORS_ORIGINS` | Comma-separated exact HTTPS frontend origin(s) |
| `DATABASE_URL` | PostgreSQL connection string |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side Supabase secret key for Storage & Auth header |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Google Gemini Vision credentials & model (`gemini-3.5-flash-lite`) |
| `MAX_UPLOAD_SIZE_MB` | Per-file upload cap enforced on scan & AI endpoints (default `25`) |
| `AGRIVISION_GROUNDED_SEG` | Optional rollback toggle for grounded contour segmentation (`true`/`false`) |

**Frontend (`frontend/.env.local` — public `VITE_` keys only):**

| Variable | Purpose |
|---|---|
| `VITE_SUPABASE_URL` | Supabase project endpoint |
| `VITE_SUPABASE_ANON_KEY` | Public publishable anon key |
| `VITE_API_BASE_URL` | FastAPI backend URL |

---

## Screenshots

### 1. Login & Authentication
![AgriVision Login & Create Account](docs/screenshots/01_login.jpg)

### 2. Home Dashboard
![AgriVision Home Dashboard](docs/screenshots/02_home.jpg)

### 3. Leaf Scanning (Live Electric-Blue Scanning Beam)
![AgriVision Leaf Scanning Pipeline](docs/screenshots/03_leaf_scan.jpg)

### 4. Leaf Damage Detection & Pixel-Level Contours
![AgriVision Leaf Damage Detection](docs/screenshots/04_leaf_damage_detection.jpg)

### 5. Interactive Field Boundary Map (Leaflet GeoJSON)
![AgriVision Field Boundary Map](docs/screenshots/05_field_boundary_map.jpg)

### 6. Scan Options (Single, Multiple, Live & Video Modes)
![AgriVision Scan Options](docs/screenshots/06_scan_options.jpg)

### 7. Crop Health Report (Generated PDF)
![AgriVision Crop Health PDF Report](docs/screenshots/07_crop_health_report.jpg)

---

## Security & Privacy

- All protected API calls verify Bearer tokens live against Supabase `/auth/v1/user`.
- User isolation is enforced via PostgreSQL Row-Level Security (RLS) policies across migrations and `user_id` ORM filters.
- Uploaded media is stored in private Supabase Storage buckets and served via short-lived signed URLs.
- Chunked upload-size validation (`HTTP 413`) and per-user/IP sliding-window rate limiting (`HTTP 429`) protect AI and PDF endpoints.
- `.gitignore` excludes all `.env` files and local uploads. **Never commit secrets or real farmer data.**

---

## Current Status & Future Scope

**Verified & Working:** All 4 scanning modes, OOD-calibrated MobileNetV3-Small classifier (`97.22%` test accuracy on PlantVillage subset; `89.17%` OOD rejection), `field_level_analysis_v1`, Open-Meteo weather, Sentinel-2 NDVI, GeoJSON field boundaries, EN/HI/MR PDF export, `22/22` backend tests, and clean Vite production build.

**Planned Next Steps:**
- Move base64 CV overlay images out of PostgreSQL `reports.assessment` JSONB into Supabase Storage to minimize database egress.
- Train and evaluate **Model B** (pixel-level damage segmentation) once verified ground-truth masks are complete.
- Add progressive streaming results (SSE) for multi-image and video scans.
- Complete physical mobile/webcam hardware QA and server-backed push notifications.

---

## Datasets & Model Artifacts

Large raw datasets (`ai_ml/data/`, ~1.15 GB) are excluded from Git. Reproducible download and preparation scripts are included under `ai_ml/`:
- **PlantVillage:** `python ai_ml/download_plantvillage.py` (used to train `ai_ml/artifacts/crop_classifier.pt` — 12 classes, `97.22%` test accuracy — and `ood_profile.pt`).
- **PlantDoc:** Cleaned manifest and audit logs included in `ai_ml/artifacts/` (`plantdoc_clean_audit.json`, `plantdoc_clean_manifest.csv`, `model_a_candidate/model_a_best.pt` — binary `92.02%` test accuracy).

---

## Team & Support

- **Developer / Maintainer:** Harsh Purohit (`@harshpurohit921-tech`)
- **Hackathon:** Global Innovation League / STEM Hackathon — **AI for Humanity**
- **Contact:** harshpurohit921@gmail.com
