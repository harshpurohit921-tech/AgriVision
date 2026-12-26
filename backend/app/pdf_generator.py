"""
Genuine server-side PDF generator for AgriVision Crop Health Reports using ReportLab.
Produces clean, farmer-friendly, AgriVision-branded downloadable PDF files with
aspect-ratio-preserved logo and imagery (portrait, landscape, square), clear metrics,
supplementary plant identification, visible symptoms, weather/soil context,
recommendations, and honest limitations.
"""

from __future__ import annotations

import base64
import io
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from PIL import Image as PILImage
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import (
    Image as RLImage,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

LOGO_PATH = (
    Path(__file__).resolve().parent.parent.parent
    / "frontend"
    / "src"
    / "assets"
    / "agrivision-logo.png"
)

TEAL = colors.HexColor("#0D9488")
GREEN = colors.HexColor("#176B45")
AMBER = colors.HexColor("#D97706")
RED = colors.HexColor("#DC2626")
INK = colors.HexColor("#142B3B")
MUTED = colors.HexColor("#526471")
LIGHT_BG = colors.HexColor("#F2F7F4")
BORDER = colors.HexColor("#DCE7E0")


def _decode_data_uri(uri: str | None) -> io.BytesIO | None:
    if not uri or "," not in uri or not uri.startswith("data:image/"):
        return None
    try:
        _, b64 = uri.split(",", 1)
        return io.BytesIO(base64.b64decode(b64))
    except Exception:
        return None


def _fit_rl_image(src: str | io.BytesIO, max_w: float, max_h: float) -> RLImage | None:
    """Loads an image into ReportLab preserving its true aspect ratio (zero stretching)."""
    try:
        if isinstance(src, io.BytesIO):
            src.seek(0)
            with PILImage.open(src) as im:
                iw, ih = im.size
            src.seek(0)
        else:
            with PILImage.open(src) as im:
                iw, ih = im.size
        if iw <= 0 or ih <= 0:
            return None
        scale = min(max_w / iw, max_h / ih)
        img = RLImage(src, width=iw * scale, height=ih * scale)
        img.hAlign = "CENTER"
        return img
    except Exception:
        return None


def _pick_pdf_fonts(language: str) -> tuple[str, str]:
    """Registers a Devanagari-capable system TTF font when generating hi/mr PDFs."""
    if language in ("hi", "mr"):
        try:
            from reportlab.pdfbase import pdfmetrics
            from reportlab.pdfbase.ttfonts import TTFont

            for candidate in (
                r"C:\Windows\Fonts\mangal.ttf",
                r"C:\Windows\Fonts\Nirmala.ttf",
                r"C:\Windows\Fonts\aparaj.ttf",
                "/usr/share/fonts/truetype/noto/NotoSansDevanagari-Regular.ttf",
            ):
                if Path(candidate).exists():
                    name = "AgriDevanagari"
                    if name not in pdfmetrics.getRegisteredFontNames():
                        pdfmetrics.registerFont(TTFont(name, candidate))
                    return name, name
        except Exception:
            pass
    return "Helvetica", "Helvetica-Bold"


PDF_LABELS: dict[str, dict[str, str]] = {
    "en": {
        "title": "Crop Health Report",
        "plant": "Farmer-selected crop",
        "status": "Health Status",
        "condition": "Condition / Issue",
        "score": "Health Score",
        "severity": "Severity",
        "confidence": "Confidence",
        "farm": "Farm / Field",
        "stress": "Visible Stress",
        "summary_sec": "Summary & Key Findings",
        "visual_sec": "Visual Evidence",
        "env_sec": "Weather & Soil Context",
        "recs_sec": "Recommended Next Steps",
        "note_sec": "Important Note",
        "legend": "Teal = Healthy tissue • Amber = Yellowing / stress • Red = Lesions / holes • Purple = Physical damage.",
        "temp": "Temperature",
        "humidity": "Humidity",
        "rainfall": "Rainfall",
        "wind": "Wind Speed",
    },
    "hi": {
        "title": "फसल स्वास्थ्य रिपोर्ट",
        "plant": "किसान द्वारा चयनित फसल",
        "status": "स्वास्थ्य स्थिति",
        "condition": "समस्या / स्थिति",
        "score": "स्वास्थ्य स्कोर",
        "severity": "गंभीरता",
        "confidence": "विश्वास स्तर",
        "farm": "खेत / भूखंड",
        "stress": "दिखने वाला तनाव",
        "summary_sec": "सारांश और मुख्य निष्कर्ष",
        "visual_sec": "दृश्य प्रमाण",
        "env_sec": "मौसम और मिट्टी की जानकारी",
        "recs_sec": "सुझाए गए अगले कदम",
        "note_sec": "महत्वपूर्ण सूचना",
        "legend": "हरा = स्वस्थ भाग • पीला = पीलापन / तनाव • लाल = धब्बे / छेद • बैंगनी = भौतिक क्षति।",
        "temp": "तापमान",
        "humidity": "आर्द्रता",
        "rainfall": "वर्षा",
        "wind": "हवा की गति",
    },
    "mr": {
        "title": "पीक आरोग्य अहवाल",
        "plant": "शेतकऱ्याने निवडलेले पीक",
        "status": "आरोग्य स्थिती",
        "condition": "समस्या / स्थिती",
        "score": "आरोग्य गुण",
        "severity": "तीव्रता",
        "confidence": "विश्वास पातळी",
        "farm": "शेत / प्लॉट",
        "stress": "दिसणारा ताण",
        "summary_sec": "सारांश आणि मुख्य निष्कर्ष",
        "visual_sec": "दृश्य पुरावा",
        "env_sec": "हवामान आणि मातीची माहिती",
        "recs_sec": "सुचवलेली पुढील पावले",
        "note_sec": "महत्त्वाची सूचना",
        "legend": "हिरवा = निरोगी भाग • पिवळा = पिवळसरपणा / ताण • लाल = डाग / छिद्रे • जांभळा = भौतिक नुकसान.",
        "temp": "तापमान",
        "humidity": "आर्द्रता",
        "rainfall": "पाऊस",
        "wind": "वाऱ्याचा वेग",
    },
}


def _find_chromium_binary() -> str | None:
    for candidate in (
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
    ):
        if Path(candidate).exists():
            return candidate
    return None


def _render_html_pdf_chromium(
    report: dict[str, Any],
    lbl: dict[str, str],
    crop_label: str,
    health_status: str,
    condition_label: str,
    health_val: Any,
    severity_label: str,
    conf_str: str,
    farm_name: str | None,
    field_name: str | None,
    stress_pct: Any,
    summary: str,
    recommendations: list[str],
    det_uri: str | None,
    seg_uri: str | None,
    weather: dict[str, Any] | None,
    language: str,
) -> bytes | None:
    """Uses headless Chromium/Edge for true HarfBuzz Devanagari shaping (HI/MR conjuncts & matras)."""
    import html as _html
    import subprocess
    import tempfile

    chrome = _find_chromium_binary()
    if not chrome:
        return None

    logo_data = ""
    if LOGO_PATH.exists():
        try:
            logo_data = "data:image/png;base64," + base64.b64encode(LOGO_PATH.read_bytes()).decode("ascii")
        except Exception:
            pass

    esc = lambda v: _html.escape("" if v is None else str(v))
    viewpoints = (report.get("assessment") or {}).get("viewpoint_results") or []
    timeline_frames = (report.get("assessment") or {}).get("timeline") or []
    imgs_html = ""
    if len(timeline_frames) > 0:
        fr_cards = ""
        for fr in timeline_frames:
            ve_fr = fr.get("visual_evidence") or {}
            fr_img = ve_fr.get("detection_overlay_uri") or ve_fr.get("original_oriented_uri")
            fr_status = fr.get("health_status") or fr.get("condition") or "—"
            fr_stress = fr.get("stress_ratio_percent")
            fr_dets = fr.get("detections_count", 0)
            fr_img_html = (
                f'<img src="{fr_img}" alt="Frame at {esc(fr.get("timestamp_seconds"))}s" />'
                if fr_img
                else '<div class="small" style="padding:20px 0;">No frame preview</div>'
            )
            fr_cards += (
                f'<div class="img-card" style="text-align:left;page-break-inside:avoid;">'
                f'<div style="text-align:center;">{fr_img_html}</div>'
                f'<div style="font-weight:700;font-size:10.5px;margin-top:6px;">{esc(fr.get("timestamp_seconds"))}s • {esc(fr_status)}</div>'
                f'<div class="small">Stress: {esc(fr_stress if fr_stress is not None else "—")}% • Regions: {esc(fr_dets)}</div>'
                f'</div>'
            )
        imgs_html = (
            f'<h2>Video Frame-by-Frame CV Analysis ({len(timeline_frames)} frames)</h2>'
            f'<div class="img-grid" style="grid-template-columns: repeat(2, 1fr);">{fr_cards}</div>'
            f'<p class="small">{esc(lbl["legend"])}</p>'
        )
    elif len(viewpoints) > 1:
        vp_cards = ""
        for idx, vp in enumerate(viewpoints, start=1):
            ve_vp = vp.get("visual_evidence") or {}
            vp_img = ve_vp.get("detection_overlay_uri") or ve_vp.get("original_oriented_uri")
            vp_status = vp.get("status") or "completed"
            vp_cond = vp.get("condition") or "—"
            vp_stress = vp.get("stress_ratio_percent")
            vp_dets = vp.get("detections_count", 0)
            vp_img_html = (
                f'<img src="{vp_img}" alt="{esc(vp.get("filename") or f"Image {idx}")}" />'
                if vp_img
                else f'<div class="small" style="padding:24px 0;">{esc(vp_status.title())}</div>'
            )
            vp_cards += (
                f'<div class="img-card" style="text-align:left;page-break-inside:avoid;">'
                f'<div style="text-align:center;">{vp_img_html}</div>'
                f'<div style="font-weight:700;font-size:10.5px;margin-top:6px;">Image {idx}: {esc(vp.get("filename"))}</div>'
                f'<div class="small">Status: <b>{esc(vp_status.title())}</b> • Condition: {esc(vp_cond)}</div>'
                f'<div class="small">Visible Stress: {esc(vp_stress if vp_stress is not None else "—")}% • Detections: {esc(vp_dets)}</div>'
                f'</div>'
            )
        imgs_html = (
            f'<h2>All Uploaded Images ({len(viewpoints)})</h2>'
            f'<div class="img-grid" style="grid-template-columns: repeat(2, 1fr);">{vp_cards}</div>'
            f'<p class="small">{esc(lbl["legend"])}</p>'
        )
    elif det_uri or seg_uri:
        cards = ""
        if det_uri:
            cards += f'<div class="img-card"><img src="{det_uri}" alt="Detection" /></div>'
        if seg_uri:
            cards += f'<div class="img-card"><img src="{seg_uri}" alt="Segmentation" /></div>'
        imgs_html = f'<h2>{esc(lbl["visual_sec"])}</h2><div class="img-grid">{cards}</div><p class="small">{esc(lbl["legend"])}</p>'

    recs_html = "".join(f"<li>{esc(r)}</li>" for r in recommendations) if recommendations else "<li>—</li>"
    farm_txt = f"{farm_name or '—'}{f' • {field_name}' if field_name else ''}"
    score_txt = f"{health_val}/100" if health_val is not None else "—"
    stress_txt = f"{stress_pct}%" if stress_pct is not None else "—"

    weather_html = ""
    if weather and weather.get("available") and weather.get("current"):
        wc = weather["current"]
        weather_html = (
            f'<h2>{esc(lbl["env_sec"])}</h2>'
            f'<table><tr>'
            f'<td class="k">{esc(lbl["temp"])}</td><td>{esc(wc.get("temperature_c"))} °C</td>'
            f'<td class="k">{esc(lbl["humidity"])}</td><td>{esc(wc.get("humidity_percent"))} %</td>'
            f'</tr><tr>'
            f'<td class="k">{esc(lbl["rainfall"])}</td><td>{esc(wc.get("rainfall_mm"))} mm</td>'
            f'<td class="k">{esc(lbl["wind"])}</td><td>{esc(wc.get("wind_speed_kmh"))} km/h</td>'
            f'</tr></table>'
            f'<p class="small">{esc(weather.get("location"))} • {esc(weather.get("source"))}</p>'
        )

    crop_row_html = (
        f'<tr><td class="k">{esc(lbl["plant"])}</td><td colspan="3">{esc(crop_label)}</td></tr>'
        if crop_label
        else ""
    )
    field_analysis_data = (report.get("assessment") or {}).get("field_analysis") or None
    field_indices_data = (report.get("assessment") or {}).get("field_indices") or None
    field_html = ""
    if isinstance(field_analysis_data, dict):
        obs_li = "".join(f"<li>{esc(x)}</li>" for x in (field_analysis_data.get("observable_findings") or []))
        unav_li = "".join(f"<li>{esc(x)}</li>" for x in (field_analysis_data.get("unavailable_information") or []))
        exg_v = (field_indices_data or {}).get("mean_exg_normalized")
        vari_v = (field_indices_data or {}).get("mean_vari_rgb_proxy")
        field_html = (
            f'<h2>Field-Level Analysis (Ground Zone — Sky Excluded)</h2>'
            f'<table><tr>'
            f'<td class="k">Crop Coverage</td><td>{esc(field_analysis_data.get("crop_coverage_percent"))}%</td>'
            f'<td class="k">Bare / Non-Green</td><td>{esc(field_analysis_data.get("bare_or_non_green_ground_percent"))}%</td>'
            f'</tr><tr>'
            f'<td class="k">Distribution</td><td>{esc(str(field_analysis_data.get("vegetation_distribution") or "").replace("_", " ").title())}</td>'
            f'<td class="k">Uniformity</td><td>{esc(field_analysis_data.get("spatial_uniformity_percent"))}%</td>'
            f'</tr><tr>'
            f'<td class="k">RGB Proxy Indices</td><td>ExG={esc(exg_v)} • VARI={esc(vari_v)}</td>'
            f'<td class="k">True NDVI</td><td>Unavailable (standard RGB image)</td>'
            f'</tr></table>'
            f'<ul>{obs_li}</ul>'
            f'<p class="small"><b>Unavailable information:</b></p><ul>{unav_li}</ul>'
        )
    doc_html = f"""<!doctype html>
<html lang="{esc(language)}">
<head>
<meta charset="utf-8" />
<title>AgriVision — {esc(lbl['title'])}</title>
<style>
  @page {{ size: A4; margin: 14mm; }}
  body {{ font-family: "Nirmala UI", "Mangal", "Segoe UI", system-ui, sans-serif; color: #142B3B; margin: 0; font-size: 12px; line-height: 1.5; }}
  .logo {{ height: 34px; margin-bottom: 10px; }}
  h1 {{ font-size: 22px; margin: 0 0 2px; color: #142B3B; }}
  h2 {{ font-size: 13.5px; margin: 16px 0 6px; color: #176B45; border-bottom: 1px solid #DCE7E0; padding-bottom: 3px; }}
  .meta-sub {{ font-size: 10px; color: #526471; margin-bottom: 12px; }}
  table {{ width: 100%; border-collapse: collapse; margin-top: 4px; }}
  td {{ border: 1px solid #DCE7E0; padding: 6px 8px; font-size: 11px; }}
  td.k {{ background: #F2F7F4; font-weight: 700; width: 22%; }}
  .img-grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }}
  .img-card {{ background: #F4F7F5; border: 1px solid #DCE7E0; border-radius: 8px; padding: 8px; text-align: center; }}
  .img-card img {{ max-width: 100%; max-height: 220px; object-fit: contain; }}
  .small {{ font-size: 9.5px; color: #526471; margin-top: 4px; }}
  ul {{ margin: 4px 0 0 18px; padding: 0; }}
  li {{ margin-bottom: 4px; }}
</style>
</head>
<body>
  {f'<img class="logo" src="{logo_data}" alt="AgriVision" />' if logo_data else ''}
  <h1>{esc(lbl['title'])}</h1>
  <div class="meta-sub">ID: <b>{esc(report.get('id', '—'))}</b> &nbsp;|&nbsp; {datetime.now(timezone.utc).strftime('%d %b %Y, %H:%M UTC')}</div>
  <table>
    {crop_row_html}
    <tr><td class="k">{esc(lbl['status'])}</td><td>{esc(health_status)}</td><td class="k">{esc(lbl['score'])}</td><td>{esc(score_txt)}</td></tr>
    <tr><td class="k">{esc(lbl['condition'])}</td><td>{esc(condition_label)}</td><td class="k">{esc(lbl['severity'])}</td><td>{esc(severity_label or '—')}</td></tr>
    <tr><td class="k">{esc(lbl['farm'])}</td><td>{esc(farm_txt)}</td><td class="k">{esc(lbl['confidence'])}</td><td>{esc(conf_str)}</td></tr>
    <tr><td class="k">{esc(lbl['stress'])}</td><td colspan="3">{esc(stress_txt)}</td></tr>
  </table>
  <h2>{esc(lbl['summary_sec'])}</h2>
  <p>{esc(summary)}</p>
  {field_html}
  {imgs_html}
  {weather_html}
  <h2>{esc(lbl['recs_sec'])}</h2>
  <ul>{recs_html}</ul>
</body>
</html>"""

    with tempfile.TemporaryDirectory() as tmpdir:
        html_path = Path(tmpdir) / "report.html"
        pdf_path = Path(tmpdir) / "report.pdf"
        html_path.write_text(doc_html, encoding="utf-8")
        try:
            subprocess.run(
                [
                    chrome,
                    "--headless=new",
                    "--disable-gpu",
                    "--no-sandbox",
                    f"--print-to-pdf={pdf_path}",
                    "--no-pdf-header-footer",
                    html_path.as_uri(),
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=20,
                check=True,
            )
            if pdf_path.exists() and pdf_path.stat().st_size > 500:
                return pdf_path.read_bytes()
        except Exception:
            return None
    return None


def generate_crop_health_pdf(
    report: dict[str, Any],
    scan: dict[str, Any] | None = None,
    farm_name: str | None = None,
    field_name: str | None = None,
    weather: dict[str, Any] | None = None,
    soil: dict[str, Any] | None = None,
    language: str = "en",
) -> bytes:
    lang = language if language in ("en", "hi", "mr") else "en"
    lbl = PDF_LABELS[lang]
    # Use headless Chromium for all 3 languages (EN/HI/MR) for consistent layout
    # and true HarfBuzz Devanagari conjunct & matra shaping.
    if True:
        assessment_tmp = report.get("assessment") or {}
        gemini_tmp = assessment_tmp.get("gemini_explanation") or {}
        # Only display crop name if explicitly selected by the farmer — never AI-generated.
        crop_tmp = str(
            assessment_tmp.get("farmer_selected_crop")
            or assessment_tmp.get("user_selected_crop")
            or (scan or {}).get("crop_type")
            or ""
        ).strip()
        ve_tmp = assessment_tmp.get("visual_evidence") or {}
        conf_tmp = report.get("confidence") if report.get("confidence") is not None else assessment_tmp.get("confidence")
        conf_s = f"{float(conf_tmp) * 100:.0f}%" if conf_tmp is not None else "—"
        chrome_pdf = _render_html_pdf_chromium(
            report=report,
            lbl=lbl,
            crop_label=crop_tmp,
            health_status=assessment_tmp.get("health_status") or assessment_tmp.get("condition") or "—",
            condition_label=assessment_tmp.get("condition") or "—",
            health_val=assessment_tmp.get("health_score"),
            severity_label=str(assessment_tmp.get("severity") or "").title(),
            conf_str=conf_s,
            farm_name=farm_name,
            field_name=field_name,
            stress_pct=(assessment_tmp.get("stress_assessment") or {}).get("stress_ratio_percent"),
            summary=report.get("summary") or gemini_tmp.get("summary") or "—",
            recommendations=list(report.get("recommendations") or gemini_tmp.get("recommendations") or []),
            det_uri=ve_tmp.get("detection_overlay_uri") or ve_tmp.get("original_oriented_uri"),
            seg_uri=ve_tmp.get("segmentation_overlay_uri"),
            weather=weather,
            language=lang,
        )
        if chrome_pdf:
            return chrome_pdf
    font_reg, font_bold = _pick_pdf_fonts(lang)
    buf = io.BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=1.6 * cm,
        rightMargin=1.6 * cm,
        topMargin=1.4 * cm,
        bottomMargin=1.4 * cm,
        title=f"AgriVision — {lbl['title']}",
    )

    styles = getSampleStyleSheet()
    h_title = ParagraphStyle("AVTitle", parent=styles["Heading1"], fontName=font_bold, fontSize=18, textColor=INK, spaceAfter=3)
    h_sec = ParagraphStyle("AVSec", parent=styles["Heading2"], fontName=font_bold, fontSize=11.5, textColor=GREEN, spaceBefore=12, spaceAfter=5)
    body = ParagraphStyle("AVBody", parent=styles["Normal"], fontName=font_reg, fontSize=9.5, leading=13.8, textColor=INK)
    small = ParagraphStyle("AVSmall", parent=styles["Normal"], fontName=font_reg, fontSize=8, leading=11.5, textColor=MUTED)

    story: list[Any] = []

    # Header with exact AgriVision logo (true aspect ratio)
    if LOGO_PATH.exists():
        logo = _fit_rl_image(str(LOGO_PATH), max_w=4.8 * cm, max_h=1.25 * cm)
        if logo is not None:
            logo.hAlign = "LEFT"
            story.append(logo)
            story.append(Spacer(1, 0.25 * cm))

    assessment = report.get("assessment") or {}
    gemini = assessment.get("gemini_explanation") or {}
    supp = assessment.get("supplementary_plant_id") or gemini.get("supplementary_plant_id") or {}

    crop_label = str(
        assessment.get("farmer_selected_crop")
        or assessment.get("user_selected_crop")
        or (scan or {}).get("crop_type")
        or ""
    ).strip()

    condition_label = assessment.get("condition") or assessment.get("health_status") or report.get("status", "pending").replace("_", " ").title()
    health_status = assessment.get("health_status") or condition_label
    severity_label = str(assessment.get("severity") or "").strip().title()
    health_val = assessment.get("health_score")
    conf_val = report.get("confidence") if report.get("confidence") is not None else assessment.get("confidence")
    stress_pct = (assessment.get("stress_assessment") or {}).get("stress_ratio_percent")
    conf_str = (
        f"{float(conf_val) * 100:.0f}%"
        if conf_val is not None
        else (f"{str(assessment.get('identification_confidence_label') or supp.get('confidence_level') or 'Medium').title()} (Visual)" if supp.get("plant_name") else "—")
    )

    story.append(Paragraph(lbl["title"], h_title))
    story.append(
        Paragraph(
            f"ID: <b>{report.get('id', '—')}</b> &nbsp;|&nbsp; "
            f"{datetime.now(timezone.utc).strftime('%d %b %Y, %H:%M UTC')}",
            small,
        )
    )
    story.append(Spacer(1, 0.35 * cm))

    # Executive Summary Table (omit crop row completely unless farmer selected one)
    meta_rows = []
    if crop_label:
        meta_rows.append([lbl["plant"], crop_label, lbl["status"], health_status])
        meta_rows.append([lbl["condition"], condition_label, lbl["score"], f"{health_val}/100" if health_val is not None else "Qualitative"])
    else:
        meta_rows.append([lbl["status"], health_status, lbl["score"], f"{health_val}/100" if health_val is not None else "Qualitative"])
        meta_rows.append([lbl["condition"], condition_label, lbl["severity"], severity_label or "—"])
    meta_rows.append([lbl["farm"], f"{farm_name or '—'}{f' • {field_name}' if field_name else ''}", lbl["stress"], f"{stress_pct}%" if stress_pct is not None else "—"])
    meta_rows.append([lbl["confidence"], conf_str, "", ""])
    tbl = Table(meta_rows, colWidths=[3.0 * cm, 5.8 * cm, 3.0 * cm, 5.8 * cm])
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (0, -1), LIGHT_BG),
                ("BACKGROUND", (2, 0), (2, -1), LIGHT_BG),
                ("GRID", (0, 0), (-1, -1), 0.5, BORDER),
                ("FONTNAME", (0, 0), (0, -1), font_bold),
                ("FONTNAME", (2, 0), (2, -1), font_bold),
                ("FONTNAME", (1, 0), (1, -1), font_reg),
                ("FONTNAME", (3, 0), (3, -1), font_reg),
                ("FONTSIZE", (0, 0), (-1, -1), 8.8),
                ("TEXTCOLOR", (0, 0), (-1, -1), INK),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                ("LEFTPADDING", (0, 0), (-1, -1), 7),
                ("RIGHTPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story.append(tbl)

    # Key Findings
    story.append(Paragraph(lbl["summary_sec"], h_sec))
    summary = report.get("summary") or "Assessment is pending for this scan."
    story.append(Paragraph(summary, body))

    if gemini.get("reasoning"):
        story.append(Spacer(1, 0.15 * cm))
        story.append(Paragraph(str(gemini["reasoning"]), small))

    symptoms = gemini.get("visible_symptoms") or []
    if symptoms:
        story.append(Spacer(1, 0.18 * cm))
        story.append(Paragraph("<b>Visible Observations:</b> " + " • ".join(str(s) for s in symptoms), body))

    # Visual Evidence (true aspect ratio — portrait/landscape/square never cropped or stretched)
    ve = assessment.get("visual_evidence") or {}
    det_io = _decode_data_uri(ve.get("detection_overlay_uri")) or _decode_data_uri(ve.get("original_oriented_uri"))
    seg_io = _decode_data_uri(ve.get("segmentation_overlay_uri"))
    if det_io or seg_io:
        story.append(Paragraph(lbl["visual_sec"], h_sec))
        img_cells = []
        if det_io:
            rl = _fit_rl_image(det_io, max_w=7.8 * cm, max_h=6.8 * cm)
            if rl:
                img_cells.append(rl)
        if seg_io:
            rl = _fit_rl_image(seg_io, max_w=7.8 * cm, max_h=6.8 * cm)
            if rl:
                img_cells.append(rl)
        if img_cells:
            img_tbl = Table([img_cells], colWidths=[8.6 * cm] * len(img_cells))
            img_tbl.setStyle(
                TableStyle(
                    [
                        ("ALIGN", (0, 0), (-1, -1), "CENTER"),
                        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                        ("BACKGROUND", (0, 0), (-1, -1), LIGHT_BG),
                        ("BOX", (0, 0), (-1, -1), 0.5, BORDER),
                        ("INNERGRID", (0, 0), (-1, -1), 0.5, BORDER),
                        ("TOPPADDING", (0, 0), (-1, -1), 8),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
                    ]
                )
            )
            story.append(img_tbl)
            story.append(Spacer(1, 0.12 * cm))
            story.append(
                Paragraph(lbl["legend"], small)
            )

    # Multi-Image Viewpoint Grid (renders EVERY uploaded image in a multi-image scan!)
    vp_list = assessment.get("viewpoint_results") or []
    if len(vp_list) > 1:
        story.append(Spacer(1, 0.25 * cm))
        story.append(Paragraph(f"All Uploaded Viewpoints ({len(vp_list)})", h_sec))
        vp_rows: list[list[Any]] = []
        row_buf: list[Any] = []
        for idx, vp in enumerate(vp_list, start=1):
            vp_ve = vp.get("visual_evidence") or {}
            vp_io = _decode_data_uri(vp_ve.get("detection_overlay_uri")) or _decode_data_uri(vp_ve.get("original_oriented_uri"))
            vp_status = vp.get("status", "completed")
            caption_txt = (
                f"<b>#{idx} {vp.get('filename', 'image')}</b><br/>"
                + (
                    f"<font color='#B91C1C'>Failed: {vp.get('error', 'Processing error')}</font>"
                    if vp_status == "failed"
                    else f"<font color='#64748B'>Duplicate of {vp.get('duplicate_of', 'earlier image')}</font>"
                    if vp_status == "duplicate"
                    else f"{vp.get('crop_identification', 'Crop')} • {vp.get('condition', '')} (wt {vp.get('weight', 0)})"
                )
            )
            cell_content: list[Any] = []
            if vp_io:
                rl_vp = _fit_rl_image(vp_io, max_w=7.6 * cm, max_h=4.8 * cm)
                if rl_vp:
                    cell_content.append(rl_vp)
                    cell_content.append(Spacer(1, 0.1 * cm))
            cell_content.append(Paragraph(caption_txt, small))
            row_buf.append(cell_content)
            if len(row_buf) == 2:
                vp_rows.append(row_buf)
                row_buf = []
        if row_buf:
            row_buf.append([Paragraph("", small)])
            vp_rows.append(row_buf)
        if vp_rows:
            vp_tbl = Table(vp_rows, colWidths=[8.6 * cm, 8.6 * cm])
            vp_tbl.setStyle(
                TableStyle(
                    [
                        ("ALIGN", (0, 0), (-1, -1), "CENTER"),
                        ("VALIGN", (0, 0), (-1, -1), "TOP"),
                        ("BACKGROUND", (0, 0), (-1, -1), LIGHT_BG),
                        ("BOX", (0, 0), (-1, -1), 0.5, BORDER),
                        ("INNERGRID", (0, 0), (-1, -1), 0.5, BORDER),
                        ("TOPPADDING", (0, 0), (-1, -1), 6),
                        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                        ("LEFTPADDING", (0, 0), (-1, -1), 6),
                        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                    ]
                )
            )
            story.append(vp_tbl)

    # Environmental Context (Weather & Soil)
    story.append(Paragraph(lbl["env_sec"], h_sec))
    if weather and weather.get("available") and weather.get("current"):
        wc = weather["current"]
        story.append(
            Paragraph(
                f"<b>Weather ({weather.get('location')}):</b> "
                f"{wc.get('temperature_c')}°C, {wc.get('humidity_percent')}% humidity, "
                f"{wc.get('rainfall_mm')} mm rain, {wc.get('wind_speed_kmh')} km/h wind ({wc.get('condition')}).",
                body,
            )
        )
    else:
        story.append(Paragraph("<b>Weather:</b> Not available (add a farm location in My Farm).", body))

    if soil:
        parts = []
        if soil.get("soil_type"):
            parts.append(f"Type: {soil['soil_type']}")
        if soil.get("ph") is not None:
            parts.append(f"pH: {soil['ph']}")
        if soil.get("moisture_percent") is not None:
            parts.append(f"Moisture: {soil['moisture_percent']}%")
        if soil.get("nitrogen_kg_ha") is not None:
            parts.append(f"N: {soil['nitrogen_kg_ha']} kg/ha")
        if soil.get("phosphorus_kg_ha") is not None:
            parts.append(f"P: {soil['phosphorus_kg_ha']} kg/ha")
        if soil.get("potassium_kg_ha") is not None:
            parts.append(f"K: {soil['potassium_kg_ha']} kg/ha")
        story.append(
            Paragraph(
                f"<b>Soil ({soil.get('source_type', 'farmer_entered').replace('_', ' ').title()}):</b> "
                f"{' • '.join(parts) if parts else 'No measurements saved.'}",
                body,
            )
        )
    else:
        story.append(Paragraph("<b>Soil:</b> No soil record saved for this farm or field yet.", body))

    # Recommendations
    recs = report.get("recommendations") or gemini.get("recommendations") or []
    story.append(Paragraph(lbl["recs_sec"], h_sec))
    if recs:
        for r in recs:
            story.append(Paragraph(f"• {r}", body))
    else:
        story.append(Paragraph("• Monitor the affected area closely and consult a local agronomist if symptoms spread.", body))

    # Simple footer note
    story.append(Spacer(1, 0.25 * cm))
    story.append(Paragraph(lbl["note_sec"], h_sec))
    story.append(
        Paragraph(
            "AgriVision verified disease classification currently covers Corn/Maize, Bell Pepper, Potato, and Tomato. "
            "For other plant species, AgriVision provides a supplementary visual estimate and general guidance only. "
            "Always confirm major treatment decisions with a qualified local agronomist.",
            small,
        )
    )

    doc.build(story)
    return buf.getvalue()
