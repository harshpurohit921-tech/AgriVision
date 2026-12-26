import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Clock,
  FileDown,
  FileText,
  Info,
  Leaf,
  Loader2,
  MapPin,
  Printer,
  Share2,
  ShieldCheck,
  Video,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { TRANSLATIONS } from '../lib/i18n';
import { REPORT_TEXT, pickLocale } from '../lib/uiText';
import {
  formatFileSize,
  formatRelativeDate,
  formatShortDate,
  getScanFarmAssociations,
  loadWorkspaceData,
  type AgriVisionWorkspaceData,
  type ScanMethod,
  type ScanRecord,
} from '../lib/farmData';
import {
  getScanSession,
  type AIAnalysisResult,
  type ActiveMediaAsset,
} from '../lib/scanSession';
import { createSignedMediaUrl } from '../lib/storage';
import { API_BASE_URL, getAccessToken } from '../lib/api';
import { AppNavigation, type NavItemId } from '../components/BottomNav';
import { EnvironmentalCard } from '../components/EnvironmentalCard';
import { Modal } from '../components/Modal';
import agriLogo from '../assets/agrivision-logo.png';

const METHOD_LABELS: Record<ScanMethod, string> = {
  single: 'Single Image',
  multiple: 'Multiple Images',
  live: 'Live Scan',
  video: 'Video Analysis',
};

/**
 * Clean, structured Crop Health Report shared by both Scan → Analysis and Insights → Reports.
 * Uses the unified 3-colour system: Teal (healthy), Amber (uncertain/mild), Red (disease/high stress).
 */
export function CropHealthReportPage() {
  const { scanId } = useParams<{ scanId: string }>();
  const { user, session, loading, locale } = useAuth();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const t = TRANSLATIONS[locale];
  const R = pickLocale(REPORT_TEXT as any, locale) as NonNullable<typeof REPORT_TEXT.en>;

  const previewMode = searchParams.get('preview') === '1';

  const [workspace, setWorkspace] = useState<AgriVisionWorkspaceData>({
    farms: [],
    observations: [],
    scans: [],
    source: previewMode ? 'sample' : 'local',
  });
  const [dataLoading, setDataLoading] = useState(true);
  const [scanRecord, setScanRecord] = useState<ScanRecord | null>(null);
  const [aiResult, setAiResult] = useState<AIAnalysisResult | null>(null);
  const [mediaAssets, setMediaAssets] = useState<ActiveMediaAsset[]>([]);
  const [pdfDownloading, setPdfDownloading] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const handleDownloadPdf = async () => {
    if (!scanRecord) return;
    setPdfError(null);
    if (previewMode) {
      setPdfError(R.pdfPreviewNotice);
      return;
    }
    const token = await getAccessToken();
    if (!token) {
      setPdfError(R.pdfSignInRequired);
      return;
    }
    setPdfDownloading(true);
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/v1/reports/${encodeURIComponent(scanRecord.id)}/download?lang=${encodeURIComponent(locale)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        const msg = errBody?.detail || errBody?.error || `HTTP ${res.status}`;
        throw new Error(msg);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `AgriVision_Report_${scanRecord.id}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setToast(R.pdfDownloaded);
    } catch (err) {
      setPdfError(`${R.pdfErrorPrefix}${err instanceof Error ? err.message : 'Server error'}`);
    } finally {
      setPdfDownloading(false);
    }
  };

  useEffect(() => {
    if (!previewMode && !loading && !session) {
      navigate('/login', { replace: true });
    }
  }, [previewMode, loading, session, navigate]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    if (!scanId) {
      setDataLoading(false);
      return;
    }

    const sessionPayload = getScanSession(scanId);
    if (sessionPayload) {
      setScanRecord(sessionPayload.scan);
      setMediaAssets(sessionPayload.media);
      if (sessionPayload.aiResult) {
        setAiResult(sessionPayload.aiResult);
      }
    }

    if (!previewMode && !user) return;
    let active = true;
    setDataLoading(true);
    loadWorkspaceData(user?.id ?? null, previewMode)
      .then(async (loaded) => {
        if (!active) return;
        setWorkspace(loaded);
        if (!sessionPayload) {
          const found = loaded.scans.find((s) => s.id === scanId) ?? null;
          setScanRecord(found);
          if (found?.storagePaths && found.storagePaths.length > 0) {
            Promise.all(
              found.storagePaths.map(async (path, idx) => {
                const signed = await createSignedMediaUrl(path);
                if (!signed) return null;
                const isVideo = /\.(mp4|webm|mov)$/i.test(path);
                return {
                  id: `${found.id}_storage_${idx}`,
                  name: found.fileNames[idx] ?? path.split('/').pop() ?? 'crop_media',
                  size: found.totalSizeBytes,
                  mimeType: isVideo ? 'video/mp4' : 'image/jpeg',
                  kind: (isVideo ? 'video' : 'image') as 'video' | 'image',
                  previewUrl: signed,
                };
              })
            ).then((resolved) => {
              if (!active) return;
              const valid = resolved.filter(Boolean) as ActiveMediaAsset[];
              if (valid.length > 0) setMediaAssets(valid);
            });
          } else if (found?.previewDataUrl) {
            setMediaAssets([
              {
                id: `${found.id}_thumb`,
                name: found.fileNames[0] ?? 'crop_media',
                size: found.totalSizeBytes,
                mimeType: found.method === 'video' ? 'video/mp4' : 'image/jpeg',
                kind: found.method === 'video' ? 'video' : 'image',
                previewUrl: found.previewDataUrl,
              },
            ]);
          }
        }

        // Hydrate persisted AI report directly from backend DB whenever not already in tab session
        if (!previewMode && !sessionPayload?.aiResult) {
          try {
            const token = await getAccessToken();
            if (token && active) {
              const rRes = await fetch(
                `${API_BASE_URL}/api/v1/reports?scan_id=${encodeURIComponent(scanId)}&include_images=true&limit=1`,
                { headers: { Authorization: `Bearer ${token}` } }
              );
              if (rRes.ok && active) {
                const rJson = await rRes.json();
                const rep = rJson?.data?.items?.[0];
                if (rep?.assessment && typeof rep.assessment === 'object') {
                  const hydrated: AIAnalysisResult = {
                    ...(rep.assessment as AIAnalysisResult),
                    confidence:
                      rep.assessment.confidence !== undefined
                        ? rep.assessment.confidence
                        : rep.confidence ?? null,
                  };
                  setAiResult(hydrated);
                  // Fall back to stored visual evidence URI if no signed storage media is available
                  const origUri = hydrated.visual_evidence?.original_oriented_uri;
                  if (origUri) {
                    setMediaAssets((prev) =>
                      prev.length > 0
                        ? prev
                        : [
                            {
                              id: `${scanId}_db_orig`,
                              name: 'crop_image.jpg',
                              size: 0,
                              mimeType: 'image/jpeg',
                              kind: 'image',
                              previewUrl: origUri,
                            },
                          ]
                    );
                  }
                }
              }
            }
          } catch {
            // Keep honest pending state only when no persisted report can be reached
          }
        }

        if (active) setDataLoading(false);
      })
      .catch(() => {
        if (active) setDataLoading(false);
      });

    return () => {
      active = false;
    };
  }, [scanId, user?.id, previewMode]);

  const linkedFarm = useMemo(
    () => workspace.farms.find((f) => f.id === scanRecord?.farmId) ?? null,
    [workspace.farms, scanRecord?.farmId]
  );

  const linkedField = useMemo(
    () => linkedFarm?.fields.find((fl) => fl.id === scanRecord?.fieldId) ?? null,
    [linkedFarm, scanRecord?.fieldId]
  );

  const relatedObservations = useMemo(() => {
    if (!scanRecord?.farmId) return [];
    return workspace.observations
      .filter(
        (o) =>
          o.farmId === scanRecord.farmId &&
          (!scanRecord.fieldId || o.fieldId === scanRecord.fieldId || !o.fieldId)
      )
      .slice(0, 4);
  }, [workspace.observations, scanRecord?.farmId, scanRecord?.fieldId]);

  const allAssociations = useMemo(
    () => getScanFarmAssociations(scanRecord, workspace),
    [scanRecord, workspace]
  );

  const statusTone: 'teal' | 'amber' | 'red' = useMemo(() => {
    if (!aiResult) return 'amber';
    const hs = (aiResult.health_status || '').toLowerCase();
    if (hs === 'healthy' || (aiResult.is_healthy && aiResult.predicted_class !== 'unconfirmed')) return 'teal';
    if (hs === 'unhealthy' || (!aiResult.is_healthy && aiResult.crop_confirmed)) return 'red';
    return 'amber';
  }, [aiResult]);

  // Automatic crop naming is disabled. Only show a crop name if explicitly selected by the farmer.
  const farmerSelectedCrop = (
    (aiResult as any)?.farmer_selected_crop ||
    (aiResult as any)?.user_selected_crop ||
    scanRecord?.cropType ||
    linkedField?.cropType ||
    ''
  ).trim();
  const resolvedPlantName = farmerSelectedCrop;

  const resolvedStatus =
    aiResult?.health_status || (aiResult ? (aiResult.is_healthy ? 'Healthy' : 'Assessment Inconclusive') : 'Pending Analysis');

  const resolvedSymptoms =
    aiResult?.visible_symptoms && aiResult.visible_symptoms.length > 0
      ? aiResult.visible_symptoms
      : aiResult?.gemini_explanation?.visible_symptoms || [];

  const handleShare = async () => {
    if (!scanRecord) return;
    const text = [
      'AgriVision Crop Health Report',
      farmerSelectedCrop ? `Farmer-selected crop: ${farmerSelectedCrop}` : null,
      `Assessment: ${aiResult?.condition || 'Pending analysis'}`,
      aiResult?.health_score != null ? `Health Score: ${aiResult.health_score}/100` : null,
      aiResult?.confidence != null ? `Confidence: ${(aiResult.confidence * 100).toFixed(1)}%` : null,
    ]
      .filter(Boolean)
      .join('\n');

    if (navigator.share) {
      try {
        await navigator.share({ title: 'AgriVision Crop Health Report', text });
        return;
      } catch {
        // Cancelled
      }
    }
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        setToast('Report summary copied.');
        return;
      } catch {
        // Fallback
      }
    }
    setToast('Sharing is unavailable in this browser.');
  };

  const handleNavSelect = (id: NavItemId) => {
    if (id === 'home') navigate(previewMode ? '/preview' : '/home');
    else if (id === 'scan') navigate(previewMode ? '/scan?preview=1' : '/scan');
    else if (id === 'farm') navigate(previewMode ? '/my-farm?preview=1' : '/my-farm');
    else if (id === 'insights') navigate(previewMode ? '/insights?preview=1' : '/insights');
    else if (id === 'profile') navigate(previewMode ? '/profile?preview=1' : '/profile');
  };

  if (!previewMode && (loading || !session)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F2F7F4]">
        <img src={agriLogo} alt="AgriVision" className="h-10 w-auto opacity-90" />
      </div>
    );
  }

  const toneBadgeClass =
    statusTone === 'teal'
      ? 'bg-[#CCFBF1] text-[#0F766E] ring-1 ring-[#99F6E4]'
      : statusTone === 'red'
      ? 'bg-[#FEE2E2] text-[#B91C1C] ring-1 ring-[#FECACA]'
      : 'bg-[#FEF3C7] text-[#B45309] ring-1 ring-[#FDE68A]';

  const toneHeaderBg =
    statusTone === 'teal'
      ? 'from-[#F0FDFA] to-white border-[#99F6E4]'
      : statusTone === 'red'
      ? 'from-[#FEF2F2] to-white border-[#FECACA]'
      : 'from-[#FFFBEB] to-white border-[#FDE68A]';

  return (
    <div className="min-h-screen bg-[#F2F7F4] lg:pl-64 print:bg-white print:pl-0">
      <div className="print:hidden">
        <AppNavigation active="insights" onSelect={handleNavSelect} t={t} />
      </div>

      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-[#E6EFEA] bg-white/95 backdrop-blur-md print:static print:border-b-2 print:border-[#0D9488]">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-2 px-3.5 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => navigate(previewMode ? '/reports?preview=1' : '/reports')}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#DCE7E0] bg-white text-[#172B3A] hover:bg-[#F2F7F4] print:hidden"
            aria-label="Back to Reports"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={2.4} />
          </button>

          <div className="flex min-w-0 items-center gap-2">
            <img src={agriLogo} alt="AgriVision" className="h-7 w-auto max-w-[125px] object-contain" />
            <span className="truncate text-sm font-bold text-[#142B3B] sm:text-base">
              {R.pageTitle}
            </span>
          </div>

          <button
            type="button"
            onClick={handleShare}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#DCE7E0] bg-white text-[#172B3A] hover:bg-[#F2F7F4] print:hidden"
            aria-label="Share report"
          >
            <Share2 className="h-4 w-4" />
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-5 px-3.5 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-12 print:pb-6">
        {toast && (
          <div className="rounded-xl border border-[#99F6E4] bg-[#F0FDFA] px-4 py-2.5 text-xs font-semibold text-[#0F766E] print:hidden" role="status">
            {toast}
          </div>
        )}

        {dataLoading && !scanRecord ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-[#DCE7E0] bg-white px-5 py-14 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-[#0D9488]" />
            <p className="mt-3 text-sm font-semibold text-[#142B3B]">Loading report…</p>
          </div>
        ) : !scanRecord ? (
          <section className="rounded-2xl border border-dashed border-[#C7DBD0] bg-white px-5 py-12 text-center">
            <FileText className="mx-auto h-10 w-10 text-[#0D9488]" />
            <h1 className="mt-3 text-lg font-bold text-[#142B3B]">Report Not Found</h1>
            <p className="mx-auto mt-1.5 max-w-md text-xs text-[#5D727D] sm:text-sm">
              No saved scan matches this report. Open a report from Insights → Reports or scan a crop.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2.5">
              <Link to={previewMode ? '/reports?preview=1' : '/reports'} className="rounded-full bg-[#176B45] px-5 py-2.5 text-xs font-semibold text-white">
                Open Reports
              </Link>
              <Link to={previewMode ? '/scan?preview=1' : '/scan'} className="rounded-full border border-[#CADBD1] bg-white px-5 py-2.5 text-xs font-semibold text-[#172B3A]">
                Scan Crop
              </Link>
            </div>
          </section>
        ) : (
          <>
            {/* 1 & 2. Plant Name, Identification, Overall Health Score & Status */}
            <section className={`rounded-3xl border bg-gradient-to-br p-5 shadow-xs sm:p-6 ${toneHeaderBg}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${toneBadgeClass}`}>
                      {statusTone === 'teal' ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : statusTone === 'red' ? (
                        <AlertTriangle className="h-3.5 w-3.5" />
                      ) : (
                        <Info className="h-3.5 w-3.5" />
                      )}
                      {resolvedStatus}
                    </span>
                    {aiResult?.severity && aiResult.severity !== 'none' && (
                      <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-semibold capitalize text-[#425763] ring-1 ring-[#DCE7E0]">
                        {aiResult.severity} severity
                      </span>
                    )}
                  </div>
                  {resolvedPlantName ? (
                    <>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-[#526471]">
                        Farmer-selected crop
                      </p>
                      <h1 className="text-2xl font-extrabold tracking-tight text-[#142B3B] sm:text-3xl">
                        {resolvedPlantName}
                      </h1>
                    </>
                  ) : (
                    <h1 className="text-2xl font-extrabold tracking-tight text-[#142B3B] sm:text-3xl">
                      {aiResult?.condition || resolvedStatus}
                    </h1>
                  )}
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-[#526471]">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-[#0D9488]" />
                      {allAssociations.length > 0 ? allAssociations.join(', ') : R.unlinkedField}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-[#0D9488]" />
                      {formatShortDate(scanRecord.createdAt)} • {METHOD_LABELS[scanRecord.method]}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 print:hidden">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#CADBD1] bg-white px-3 py-2 text-xs font-semibold text-[#172B3A] hover:border-[#0D9488]"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    {R.printPdf}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadPdf}
                    disabled={pdfDownloading}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#176B45] px-3 py-2 text-xs font-semibold text-white hover:bg-[#125637] disabled:opacity-65"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                    {pdfDownloading ? R.generating : R.downloadPdf}
                  </button>
                </div>
              </div>

              {/* 3 Farmer-Focused Metric Tiles (Image Quality moved to Technical Details!) */}
              <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3">
                <MetricTile
                  label={R.overallHealth}
                  value={aiResult?.health_score != null ? `${aiResult.health_score}/100` : resolvedStatus}
                  sub={aiResult?.health_score != null ? `${resolvedStatus} • ${R.modelEstimated}` : R.qualitative}
                  tone={statusTone}
                />
                <MetricTile
                  label={R.detectedCondition}
                  value={aiResult?.condition && aiResult.condition !== 'No Confirmed Diagnosis' ? aiResult.condition : resolvedStatus}
                  sub={aiResult?.severity ? `${R.severityLabel}: ${aiResult.severity}` : '—'}
                  tone={statusTone}
                />
                <MetricTile
                  label={R.confidence}
                  value={
                    aiResult?.confidence != null
                      ? `${(aiResult.confidence * 100).toFixed(0)}%`
                      : aiResult?.identification_confidence_label
                      ? aiResult.identification_confidence_label.toUpperCase()
                      : '—'
                  }
                  sub={
                    aiResult?.stress_assessment
                      ? `${R.visibleStress}: ${aiResult.stress_assessment.stress_ratio_percent}%`
                      : R.pendingAnalysis
                  }
                  tone={aiResult?.confidence != null ? 'teal' : 'amber'}
                />
              </div>
            </section>

            {/* 3, 5 & 6. Symptoms, Severity & AI Assessment Summary */}
            <section className="rounded-2xl border border-[#DCE7E0] bg-white p-5 shadow-2xs space-y-3">
              <h2 className="flex items-center gap-2 text-base font-bold text-[#142B3B]">
                <Leaf className="h-5 w-5 text-[#0D9488]" />
                {R.assessmentHeading}
              </h2>
              {aiResult ? (
                <div className="space-y-3 text-sm leading-relaxed text-[#2E4350]">
                  {aiResult.gemini_explanation?.available && aiResult.gemini_explanation.summary ? (
                    <p>{aiResult.gemini_explanation.summary}</p>
                  ) : (
                    <p>
                      {resolvedPlantName ? `${resolvedPlantName} — ` : ''}{aiResult.condition}.
                      {aiResult.stress_assessment.stress_ratio_percent > 0
                        ? ` Visible stress covers about ${aiResult.stress_assessment.stress_ratio_percent}% of the leaf.`
                        : ' No major discoloration detected on the leaf.'}
                    </p>
                  )}
                  {resolvedSymptoms.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {resolvedSymptoms.map((sym, i) => (
                        <span
                          key={i}
                          className="rounded-full bg-[#F0FDFA] px-3 py-1 text-xs font-medium text-[#0F766E] ring-1 ring-[#99F6E4]"
                        >
                          {sym}
                        </span>
                      ))}
                    </div>
                  )}
                  {aiResult.gemini_explanation?.available && aiResult.gemini_explanation.reasoning && (
                    <p className="rounded-xl bg-[#F4F8F6] p-3 text-xs leading-relaxed text-[#425763]">
                      {aiResult.gemini_explanation.reasoning}
                    </p>
                  )}
                  {scanRecord.note && (
                    <p className="text-xs text-[#526471]">
                      <strong>Your note:</strong> {scanRecord.note}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-sm text-[#5D727D]">
                  Open AI Vision Analysis to run an assessment on this scan.
                </p>
              )}
            </section>

            {/* Visual Evidence (EXIF-safe, portrait/landscape/square friendly, no black boxes) */}
            <section className="rounded-2xl border border-[#DCE7E0] bg-white p-5 shadow-2xs">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-[#142B3B]">{R.visualEvidence}</h2>
                  <p className="text-[11px] text-[#526471]">
                    {aiResult?.crop_confirmed === false
                      ? R.detectedRegions
                      : R.maskLabel}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-[#526471]">
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-[#0D9488]" />{R.visualLegendHealthy}</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-[#D97706]" />{R.visualLegendStress}</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-[#DC2626]" />{R.visualLegendDamage}</span>
                </div>
              </div>

              {aiResult?.visual_evidence?.detection_overlay_uri || aiResult?.visual_evidence?.segmentation_overlay_uri ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {aiResult.visual_evidence.detection_overlay_uri && (
                    <div className="rounded-xl bg-[#F4F7F5] p-2 ring-1 ring-[#DCE7E0]">
                      <img
                        src={aiResult.visual_evidence.detection_overlay_uri}
                        alt="Detected stress regions"
                        className="mx-auto h-auto max-h-72 w-auto max-w-full rounded-lg object-contain"
                      />
                      <p className="mt-2 text-center text-xs font-semibold text-[#425763]">
                        Detected Regions ({aiResult.detections.length})
                      </p>
                    </div>
                  )}
                  {aiResult.visual_evidence.segmentation_overlay_uri && (
                    <div className="rounded-xl bg-[#F4F7F5] p-2 ring-1 ring-[#DCE7E0]">
                      <img
                        src={aiResult.visual_evidence.segmentation_overlay_uri}
                        alt="Leaf stress mask"
                        className="mx-auto h-auto max-h-72 w-auto max-w-full rounded-lg object-contain"
                      />
                      <p className="mt-2 text-center text-xs font-semibold text-[#425763]">
                        Foliage & Stress Mask
                      </p>
                    </div>
                  )}
                </div>
              ) : mediaAssets.length > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {mediaAssets.map((asset) => (
                    <div key={asset.id} className="rounded-xl bg-[#F4F7F5] p-2 ring-1 ring-[#DCE7E0]">
                      {asset.kind === 'video' ? (
                        <video src={asset.previewUrl} controls playsInline className="mx-auto max-h-64 w-auto max-w-full rounded-lg object-contain" />
                      ) : (
                        <img src={asset.previewUrl} alt={asset.name} className="mx-auto h-auto max-h-64 w-auto max-w-full rounded-lg object-contain" />
                      )}
                      <p className="mt-2 truncate text-center text-[11px] text-[#526471]">
                        {asset.name} • {formatFileSize(asset.size)}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex items-center gap-3 rounded-xl border border-dashed border-[#D3E2D9] bg-[#F7FBF8] p-4 text-xs text-[#5D727D]">
                  {scanRecord.method === 'video' ? <Video className="h-5 w-5 text-[#0D9488]" /> : <Camera className="h-5 w-5 text-[#0D9488]" />}
                  <span>{scanRecord.fileNames.join(', ')} ({formatFileSize(scanRecord.totalSizeBytes)})</span>
                </div>
              )}
            </section>

            {/* Practical Recommendations & Limitations */}
            <section className="rounded-2xl border border-[#DCE7E0] bg-white p-5 shadow-2xs space-y-4">
              <div>
                <h2 className="mb-2.5 flex items-center gap-2 text-base font-bold text-[#142B3B]">
                  <ShieldCheck className="h-5 w-5 text-[#0D9488]" />
                  {R.nextStepsHeading}
                </h2>
                <ul className="space-y-2 text-sm text-[#2E4350]">
                  {aiResult?.gemini_explanation?.recommendations && aiResult.gemini_explanation.recommendations.length > 0 ? (
                    aiResult.gemini_explanation.recommendations.map((rec, i) => (
                      <li key={i} className="flex items-start gap-2.5">
                        <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#0D9488]" />
                        <span>{rec}</span>
                      </li>
                    ))
                  ) : (
                    <li className="flex items-start gap-2.5 text-[#5D727D]">
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#D97706]" />
                      <span>Run AI Vision Analysis on this scan for tailored next steps.</span>
                    </li>
                  )}
                </ul>
              </div>

              {relatedObservations.length > 0 && (
                <div className="border-t border-[#EFF4F1] pt-3">
                  <p className="mb-2 text-xs font-bold uppercase tracking-wide text-[#526471]">
                    Recent Field Notes
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {relatedObservations.map((obs) => (
                      <div key={obs.id} className="rounded-xl bg-[#F6FAF7] px-3 py-2 text-xs text-[#384D59]">
                        <p>{obs.note}</p>
                        <p className="mt-0.5 text-[10px] text-[#738690]">{formatRelativeDate(obs.createdAt)}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="border-t border-[#EFF4F1] pt-3 text-xs text-[#526471]">
                <details>
                  <summary className="cursor-pointer font-bold text-[#142B3B]">
                    {R.techDetails}
                  </summary>
                  <div className="mt-1.5 space-y-1 leading-relaxed">
                    {aiResult?.quality?.quality_score != null && (
                      <p>
                        Image clarity score: <strong>{aiResult.quality.quality_score}/100</strong> ({aiResult.quality.is_sharp ? 'sharp focus' : 'slightly soft focus'})
                      </p>
                    )}
                    {aiResult?.identification_source && (
                      <p>
                        Identification source: <strong>{aiResult.identification_source === 'verified_crop_model' ? 'Verified 4-crop classifier' : 'Visual species assessment'}</strong>
                      </p>
                    )}
                    <p>
                      AgriVision verified disease models cover Corn/Maize, Bell Pepper, Potato, and Tomato. For other plants, assessments combine visual symptom inspection with safe general guidance.
                    </p>
                  </div>
                </details>
              </div>
            </section>

            {/* Live Open-Meteo Environmental Intelligence */}
            <EnvironmentalCard
              farmId={linkedFarm?.id ?? null}
              location={linkedFarm?.location ?? null}
              previewMode={previewMode}
            />

            <div className="flex flex-wrap justify-between gap-2.5 print:hidden">
              <Link
                to={previewMode ? `/analysis/${encodeURIComponent(scanRecord.id)}?preview=1` : `/analysis/${encodeURIComponent(scanRecord.id)}`}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#CADBD1] bg-white px-5 py-2.5 text-xs font-semibold text-[#172B3A] hover:border-[#0D9488]"
              >
                {R.backToAnalysis}
              </Link>
              <Link
                to={previewMode ? '/reports?preview=1' : '/reports'}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#176B45] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#125637]"
              >
                {R.allReports}
              </Link>
            </div>
          </>
        )}
      </main>

      {pdfError && (
        <Modal title={R.downloadPdf} onClose={() => setPdfError(null)} closeLabel={t.close}>
          <p className="text-sm leading-relaxed text-[#425763]">{pdfError}</p>
        </Modal>
      )}
    </div>
  );
}

function MetricTile({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub: string;
  tone: 'teal' | 'amber' | 'red';
}) {
  const accent =
    tone === 'teal'
      ? 'text-[#0F766E]'
      : tone === 'red'
      ? 'text-[#B91C1C]'
      : 'text-[#B45309]';

  return (
    <div className="rounded-2xl border border-white/80 bg-white/90 px-3 py-3 text-center shadow-2xs">
      <p className="text-[11px] font-semibold text-[#526471]">{label}</p>
      <p className={`mt-1 text-lg font-extrabold leading-none sm:text-xl ${accent}`}>
        {value}
      </p>
      <p className="mt-1 truncate text-[10px] font-medium capitalize text-[#60747E]">
        {sub}
      </p>
    </div>
  );
}
