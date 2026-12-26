import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronRight,
  Clock,
  Cpu,
  Eye,
  FileText,
  Info,
  Layers,
  Leaf,
  Loader2,
  MapPin,
  RefreshCw,
  Scan,
  ShieldCheck,
  Sparkles,
  Video,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { TRANSLATIONS } from '../lib/i18n';
import { ANALYSIS_TEXT, pickLocale } from '../lib/uiText';
import { API_BASE_URL, fetchWithAuthRetry, getAccessToken } from '../lib/api';
import {
  formatRelativeDate,
  formatShortDate,
  getScanFarmAssociations,
  invalidateWorkspaceCache,
  loadWorkspaceData,
  type AgriVisionWorkspaceData,
  type ScanMethod,
  type ScanRecord,
} from '../lib/farmData';
import {
  getScanSession,
  updateScanSessionResult,
  type AIAnalysisResult,
  type ActiveMediaAsset,
} from '../lib/scanSession';
import { createSignedMediaUrl } from '../lib/storage';
import { AppNavigation, type NavItemId } from '../components/BottomNav';
import { CVOverlayViewer } from '../components/CVOverlayViewer';
import { EnvironmentalCard } from '../components/EnvironmentalCard';
import agriLogo from '../assets/agrivision-logo.png';

type PipelineStepId =
  | 'validation'
  | 'preprocessing'
  | 'vision'
  | 'context'
  | 'assessment';

type StepState = 'pending' | 'running' | 'done' | 'unavailable' | 'failed';
type RunStatus = 'processing' | 'completed' | 'preview_ready' | 'failed';
type VisualTab = 'original' | 'comparison' | 'detection' | 'segmentation';

const METHOD_LABELS_I18N: Record<'en' | 'hi' | 'mr', Record<ScanMethod, string>> = {
  en: { single: 'Single Image', multiple: 'Multiple Images', live: 'Live Scan', video: 'Video Analysis' },
  hi: { single: 'एक फ़ोटो', multiple: 'कई फ़ोटो', live: 'लाइव स्कैन', video: 'वीडियो विश्लेषण' },
  mr: { single: 'एक फोटो', multiple: 'अनेक फोटो', live: 'लाइव्ह स्कॅन', video: 'व्हिडिओ विश्लेषण' },
};

const PIPELINE_I18N: Record<'en' | 'hi' | 'mr', Record<PipelineStepId, { title: string; description: string }>> = {
  en: {
    validation: { title: 'Input Validation', description: 'Verifies media format, resolution, and scan metadata.' },
    preprocessing: { title: 'Preprocessing', description: 'Prepares image/video frames for visual inspection.' },
    vision: { title: 'Computer Vision', description: 'Runs classification & pixel-level lesion/segmentation analysis.' },
    context: { title: 'Context Preparation', description: 'Pairs crop, farm, field, and observation context.' },
    assessment: { title: 'AI Assessment', description: 'Generates AgriVision explanation & crop health report.' },
  },
  hi: {
    validation: { title: 'इनपुट सत्यापन', description: 'फ़ाइल प्रारूप और स्कैन विवरण की जांच करता है।' },
    preprocessing: { title: 'प्रीप्रोसेसिंग', description: 'दृश्य निरीक्षण के लिए छवि/वीडियो तैयार करता है।' },
    vision: { title: 'कंप्यूटर विज़न', description: 'वर्गीकरण और पिक्सेल-स्तरीय धब्बे/मास्क विश्लेषण चलाता है।' },
    context: { title: 'संदर्भ तैयारी', description: 'फसल, खेत, भूखंड और मौसम की जानकारी जोड़ता है।' },
    assessment: { title: 'AI मूल्यांकन', description: 'AgriVision निष्कर्ष और फसल स्वास्थ्य रिपोर्ट तैयार करता है।' },
  },
  mr: {
    validation: { title: 'इनपुट पडताळणी', description: 'फाईल प्रकार आणि स्कॅन तपशीलाची तपासणी करते.' },
    preprocessing: { title: 'प्रीप्रोसेसिंग', description: 'तपासणीसाठी फोटो/व्हिडिओ फ्रेम तयार करते.' },
    vision: { title: 'कॉम्प्युटर व्हिजन', description: 'वर्गीकरण आणि पिक्सेल-स्तरीय डाग/मास्क विश्लेषण करते.' },
    context: { title: 'संदर्भ तयारी', description: 'पीक, शेत, प्लॉट आणि हवामान माहिती जोडते.' },
    assessment: { title: 'AI मूल्यमापन', description: 'AgriVision निष्कर्ष आणि पीक आरोग्य अहवाल तयार करते.' },
  },
};

const STEP_STATE_I18N: Record<'en' | 'hi' | 'mr', Record<StepState, string>> = {
  en: { done: 'Completed', running: 'Running…', unavailable: 'Unavailable', failed: 'Failed', pending: 'Queued' },
  hi: { done: 'पूर्ण', running: 'चालू…', unavailable: 'उपलब्ध नहीं', failed: 'विफल', pending: 'प्रतीक्षारत' },
  mr: { done: 'पूर्ण', running: 'सुरू…', unavailable: 'उपलब्ध नाही', failed: 'अयशस्वी', pending: 'प्रतीक्षेत' },
};

const PIPELINE_STEPS: Array<{
  id: PipelineStepId;
  title: string;
  description: string;
  Icon: typeof ShieldCheck;
}> = [
  {
    id: 'validation',
    title: 'Input Validation',
    description: 'Verifies media format, resolution, and scan metadata.',
    Icon: ShieldCheck,
  },
  {
    id: 'preprocessing',
    title: 'Preprocessing',
    description: 'Prepares image/video frames for visual inspection.',
    Icon: Scan,
  },
  {
    id: 'vision',
    title: 'Computer Vision',
    description: 'Runs PyTorch classification & OpenCV lesion/segmentation analysis.',
    Icon: Eye,
  },
  {
    id: 'context',
    title: 'Context Preparation',
    description: 'Pairs crop, farm, field, and observation context.',
    Icon: Layers,
  },
  {
    id: 'assessment',
    title: 'AI Assessment',
    description: 'Generates AgriVision AI explanation & crop health report.',
    Icon: Cpu,
  },
];

function initialStepStates(): Record<PipelineStepId, StepState> {
  return {
    validation: 'pending',
    preprocessing: 'pending',
    vision: 'pending',
    context: 'pending',
    assessment: 'pending',
  };
}

export function AnalysisPage() {
  const { scanId } = useParams<{ scanId: string }>();
  const { user, session, loading, locale } = useAuth();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const t = TRANSLATIONS[locale];
  const uiLocale: 'en' | 'hi' | 'mr' = locale === 'hi' || locale === 'mr' ? locale : 'en';
  const A = pickLocale(ANALYSIS_TEXT as any, locale) as NonNullable<typeof ANALYSIS_TEXT.en>;

  const previewMode = searchParams.get('preview') === '1';

  const [workspace, setWorkspace] = useState<AgriVisionWorkspaceData>({
    farms: [],
    observations: [],
    scans: [],
    source: previewMode ? 'sample' : 'local',
  });
  const [dataLoading, setDataLoading] = useState(true);
  const [scanRecord, setScanRecord] = useState<ScanRecord | null>(null);
  const [mediaAssets, setMediaAssets] = useState<ActiveMediaAsset[]>([]);
  const [selectedMediaIdx, setSelectedMediaIdx] = useState(0);
  const [selectedViewId, setSelectedViewId] = useState<string | null>(null);

  const [aiResult, setAiResult] = useState<AIAnalysisResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [runStatus, setRunStatus] = useState<RunStatus>('processing');
  const [stepStates, setStepStates] = useState<Record<PipelineStepId, StepState>>(
    initialStepStates
  );
  const [visualTab, setVisualTab] = useState<VisualTab>('original');
  const [attempt, setAttempt] = useState(0);
  const hasStartedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!previewMode && !loading && !session) {
      navigate('/login', { replace: true });
    }
  }, [previewMode, loading, session, navigate]);

  // Load workspace + matching scan session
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
          // Hydrate persisted completed report BEFORE triggering scanRecord effect so
          // opening a saved scan immediately displays all images & findings without re-running AI.
          let hydratedReport = false;
          if (!previewMode && found) {
            try {
              const repResp = await fetchWithAuthRetry(
                `${API_BASE_URL}/api/v1/reports?scan_id=${encodeURIComponent(scanId)}&include_images=true&limit=1`
              );
              if (repResp.ok) {
                const repJson = await repResp.json();
                const repItem = repJson?.data?.items?.[0];
                if (active && repItem?.assessment && repItem.status === 'completed') {
                  setAiResult(repItem.assessment as AIAnalysisResult);
                  hydratedReport = true;
                }
              }
            } catch {
              // Fall through to normal signed-URL / retry flow
            }
          }
          if (!active) return;
          setScanRecord(found);
          if (hydratedReport) {
            setRunStatus('completed');
            setStepStates({
              validation: 'done',
              preprocessing: 'done',
              vision: 'done',
              context: 'done',
              assessment: 'done',
            });
          }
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
        setDataLoading(false);
      })
      .catch(() => {
        if (active) setDataLoading(false);
      });

    return () => {
      active = false;
    };
  }, [scanId, user?.id, previewMode]);

  // Execute real AI pipeline against FastAPI backend when scan is ready
  useEffect(() => {
    if (!scanRecord) return;
    const runKey = `${scanRecord.id}_${attempt}`;
    if (hasStartedRef.current === runKey) return;
    if (aiResult && attempt === 0) {
      setStepStates({
        validation: 'done',
        preprocessing: 'done',
        vision: 'done',
        context: 'done',
        assessment: 'done',
      });
      setRunStatus('completed');
      return;
    }

    hasStartedRef.current = runKey;
    setErrorMessage(null);

    if (previewMode) {
      setRunStatus('processing');
      setStepStates({ ...initialStepStates(), validation: 'running' });
      const t1 = window.setTimeout(() => {
        setStepStates((p) => ({ ...p, validation: 'done', preprocessing: 'done', context: 'done', vision: 'unavailable', assessment: 'unavailable' }));
        setRunStatus('preview_ready');
      }, 650);
      return () => window.clearTimeout(t1);
    }

    let cancelled = false;
    const runRealInference = async () => {
      setRunStatus('processing');
      setStepStates({
        validation: 'done',
        preprocessing: 'running',
        vision: 'pending',
        context: 'pending',
        assessment: 'pending',
      });

      const token = await getAccessToken();
      if (!token) {
        if (!cancelled) {
          setErrorMessage('Please sign in to run live AI analysis.');
          setRunStatus('failed');
          setStepStates((p) => ({ ...p, preprocessing: 'failed' }));
        }
        return;
      }

      const files = mediaAssets.map((m) => m.file).filter((f): f is File => Boolean(f));

      try {
        setStepStates((p) => ({ ...p, preprocessing: 'done', vision: 'running', context: 'running' }));

        let endpoint = '';
        const form = new FormData();
        form.append('scan_id', scanRecord.id);
        form.append('language', locale);
        if (scanRecord.cropType) form.append('crop_type', scanRecord.cropType);
        if (scanRecord.growthStage) form.append('growth_stage', scanRecord.growthStage);
        if (scanRecord.note) form.append('note', scanRecord.note);

        if (files.length > 0) {
          if (scanRecord.method === 'video') {
            endpoint = `/api/v1/ai/analyze/video`;
            form.append('file', files[0]);
            form.append('max_frames', '5');
            form.append('include_gemini', 'true');
          } else if (scanRecord.method === 'multiple' && files.length > 1) {
            endpoint = `/api/v1/ai/analyze/multiple`;
            files.forEach((f) => form.append('files', f));
            form.append('include_gemini', 'true');
          } else if (scanRecord.method === 'live') {
            endpoint = `/api/v1/ai/analyze/live`;
            form.append('file', files[0]);
            form.append('include_gemini', 'true');
          } else {
            endpoint = `/api/v1/ai/analyze/image`;
            form.append('file', files[0]);
            form.append('include_gemini', 'true');
          }
        } else {
          // Fallback to analyzing already-stored Supabase scan media
          endpoint = `/api/v1/ai/analyze/scan/${encodeURIComponent(scanRecord.id)}`;
        }

        const timeoutMs = scanRecord.method === 'video' ? 60_000 : 45_000;
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);
        let res: Response;
        try {
          res = await fetchWithAuthRetry(`${API_BASE_URL}${endpoint}`, {
            method: 'POST',
            body: form,
            signal: controller.signal,
          });
        } catch (fetchErr) {
          if (fetchErr instanceof DOMException && fetchErr.name === 'AbortError') {
            throw new Error(
              scanRecord.method === 'video'
                ? 'Video analysis timed out after 60 seconds. Please retry or upload a shorter clip.'
                : 'AI analysis timed out. Please retry.'
            );
          }
          throw fetchErr;
        } finally {
          window.clearTimeout(timeoutId);
        }

        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.data) {
          throw new Error(json?.error || json?.detail || `AI analysis failed (HTTP ${res.status})`);
        }

        if (cancelled) return;
        const result = json.data as AIAnalysisResult;
        setAiResult(result);
        updateScanSessionResult(scanRecord.id, result);
        invalidateWorkspaceCache(user?.id);
        setStepStates({
          validation: 'done',
          preprocessing: 'done',
          vision: 'done',
          context: 'done',
          assessment: result.gemini_explanation?.available === false ? 'unavailable' : 'done',
        });
        setRunStatus('completed');
        if (result.visual_evidence?.detection_overlay_uri) {
          setVisualTab('detection');
        }
      } catch (err) {
        if (cancelled) return;
        setErrorMessage(err instanceof Error ? err.message : 'Unable to reach AI analysis backend.');
        setStepStates((p) => ({
          ...p,
          preprocessing: 'done',
          vision: 'failed',
          context: 'done',
          assessment: 'failed',
        }));
        setRunStatus('failed');
      }
    };

    void runRealInference();
    return () => {
      cancelled = true;
    };
  }, [scanRecord?.id, attempt, previewMode, mediaAssets.length]);

  const linkedFarm = useMemo(
    () => workspace.farms.find((f) => f.id === scanRecord?.farmId) ?? null,
    [workspace.farms, scanRecord?.farmId]
  );

  const linkedField = useMemo(
    () => linkedFarm?.fields.find((fl) => fl.id === scanRecord?.fieldId) ?? null,
    [linkedFarm, scanRecord?.fieldId]
  );

  const allAssociations = useMemo(
    () => getScanFarmAssociations(scanRecord, workspace),
    [scanRecord, workspace]
  );

  const activeMedia = mediaAssets[selectedMediaIdx] ?? mediaAssets[0] ?? null;
  const viewpointList: any[] = aiResult?.viewpoint_results ?? [];
  const selectedViewEntry: any | null = useMemo(() => {
    if (!selectedViewId || viewpointList.length === 0) return null;
    return (
      viewpointList.find(
        (vp, i) => (vp.image_id || `${vp.filename}_${i}`) === selectedViewId
      ) ?? null
    );
  }, [selectedViewId, viewpointList]);

  const detectionUri =
    selectedViewEntry?.visual_evidence?.detection_overlay_uri ||
    aiResult?.visual_evidence?.detection_overlay_uri ||
    '';
  const segmentationUri =
    selectedViewEntry?.visual_evidence?.segmentation_overlay_uri ||
    aiResult?.visual_evidence?.segmentation_overlay_uri ||
    '';
  const orientedSrc =
    selectedViewEntry?.visual_evidence?.original_oriented_uri ||
    aiResult?.visual_evidence?.original_oriented_uri ||
    (activeMedia?.kind === 'image' ? activeMedia.previewUrl : '');
  const activeDetections = selectedViewEntry
    ? selectedViewEntry.detections ?? []
    : aiResult?.detections ?? [];
  const activeRefContours = selectedViewEntry
    ? selectedViewEntry.reference_contours ?? []
    : aiResult?.reference_contours ?? [];
  const isCropConfirmed = aiResult
    ? aiResult.crop_confirmed !== false && aiResult.predicted_class !== 'unconfirmed'
    : true;
  const hasOverlays = Boolean(detectionUri || segmentationUri || (aiResult && orientedSrc));
  const hasRealDetections = Boolean(activeDetections.length > 0);

  const handleRetry = () => {
    setAiResult(null);
    setVisualTab('original');
    setAttempt((n) => n + 1);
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

  return (
    <div className="min-h-screen bg-[#F2F7F4] lg:pl-64">
      <AppNavigation active="scan" onSelect={handleNavSelect} t={t} />

      <header className="sticky top-0 z-30 border-b border-[#E6EFEA] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-2 px-3.5 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => navigate(previewMode ? '/scan?preview=1' : '/scan')}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#DCE7E0] bg-white text-[#172B3A] shadow-2xs transition hover:bg-[#F2F7F4]"
            aria-label="Back to Scan"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={2.4} />
          </button>

          <div className="flex min-w-0 items-center gap-2">
            <img
              src={agriLogo}
              alt="AgriVision"
              className="h-7 w-auto max-w-[125px] object-contain lg:hidden"
            />
            <span className="truncate text-sm font-bold text-[#142B3B] sm:text-base">
              {A.pageTitle}
            </span>
          </div>

          <div className="w-9 shrink-0" aria-hidden="true" />
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-4 px-3.5 pb-28 pt-4 sm:space-y-5 sm:px-6 lg:px-8 lg:pb-12">
        {dataLoading && !scanRecord ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-[#DCE7E0] bg-white px-5 py-14 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-[#176B45]" />
            <p className="mt-3 text-sm font-semibold text-[#142B3B]">
              Loading submitted scan…
            </p>
          </div>
        ) : !scanRecord ? (
          <section className="rounded-2xl border border-dashed border-[#C7DBD0] bg-white px-5 py-12 text-center shadow-2xs">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#EDF6F0] text-[#176B45]">
              <Camera className="h-6 w-6" />
            </span>
            <h1 className="mt-3 text-lg font-bold text-[#142B3B]">
              No Submitted Scan Found
            </h1>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-[#5D727D] sm:text-sm">
              AI Vision Analysis analyzes scans submitted from the Scan Your Crop screen.
            </p>
            <button
              type="button"
              onClick={() => navigate(previewMode ? '/scan?preview=1' : '/scan')}
              className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#176B45] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#125637]"
            >
              <ArrowLeft className="h-4 w-4" />
              Return to Scan Your Crop
            </button>
          </section>
        ) : (
          <>
            {/* Status Banner */}
            {runStatus === 'processing' && (
              <div
                className="flex items-center gap-3 rounded-2xl border border-[#BFE3CC] bg-[#EDF8F1] px-4 py-3 text-xs text-[#145537] sm:text-sm"
                role="status"
              >
                <Loader2 className="h-5 w-5 shrink-0 animate-spin text-[#176B45]" />
                <div>
                  <p className="font-bold">{A.runningTitle}</p>
                  <p className="text-xs text-[#2D6249]">
                    {A.runningBody}
                  </p>
                </div>
              </div>
            )}

            {runStatus === 'completed' && aiResult && (
              <div
                className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs ${
                  aiResult.predicted_class === 'unconfirmed'
                    ? 'border-[#F59E0B]/40 bg-[#FFFBEB] text-[#92400E]'
                    : aiResult.is_healthy
                    ? 'border-[#0D9488]/30 bg-[#F0FDFA] text-[#115E59]'
                    : 'border-[#DC2626]/30 bg-[#FEF2F2] text-[#991B1B]'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <CheckCircle2
                    className={`h-5 w-5 shrink-0 ${
                      aiResult.predicted_class === 'unconfirmed'
                        ? 'text-[#D97706]'
                        : aiResult.is_healthy
                        ? 'text-[#0D9488]'
                        : 'text-[#DC2626]'
                    }`}
                  />
                  <div>
                    <p className="text-sm font-bold">
                      {aiResult.crop_identification} — {aiResult.health_status || aiResult.condition}
                    </p>
                    <p>
                      {aiResult.condition && aiResult.condition !== (aiResult.health_status || '') ? (
                        <>{aiResult.condition} • </>
                      ) : null}
                      {aiResult.health_score !== null ? (
                        <>Health Score: <strong>{aiResult.health_score}/100</strong> • </>
                      ) : null}
                      {aiResult.confidence !== null ? (
                        <>Confidence: <strong>{(aiResult.confidence * 100).toFixed(0)}%</strong></>
                      ) : aiResult.identification_confidence_label ? (
                        <>Confidence: <strong className="capitalize">{aiResult.identification_confidence_label}</strong></>
                      ) : aiResult.severity ? (
                        <>Severity: <strong className="capitalize">{aiResult.severity}</strong></>
                      ) : null}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRetry}
                  className="inline-flex items-center gap-1 rounded-full border border-current/25 bg-white px-3 py-1.5 text-xs font-semibold"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {A.reAnalyze}
                </button>
              </div>
            )}

            {runStatus === 'preview_ready' && (
              <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-[#E7D4A3] bg-[#FFF8E6] px-4 py-3 text-xs text-[#6E4713]">
                <div className="flex items-start gap-2.5">
                  <Info className="mt-0.5 h-5 w-5 shrink-0 text-[#B47A1E]" />
                  <div>
                    <p className="text-sm font-bold">Preview Mode — Sign in for Real AI Analysis</p>
                    <p className="mt-0.5">
                      Live AgriVision AI analysis requires an authenticated session. Preview mode never fabricates diagnoses.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {runStatus === 'failed' && (
              <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3.5 text-xs text-red-800" role="alert">
                <div className="flex items-start gap-2.5">
                  <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                  <div>
                    <p className="text-sm font-bold">{A.failedTitle}</p>
                    <p className="mt-0.5">{errorMessage || 'Could not reach the FastAPI AI service.'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRetry}
                  className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {A.retry}
                </button>
              </div>
            )}

            {/* Main Grid: Submitted Media / Overlays + Pipeline */}
            <div className="grid gap-4 lg:grid-cols-12 lg:items-start lg:gap-5">
              <section className="rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-[0_3px_14px_rgba(20,56,38,0.05)] sm:p-5 lg:col-span-7">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h1 className="text-base font-bold text-[#142B3B] sm:text-lg">
                      {A.visualHeading}
                    </h1>
                    <p className="text-[11px] text-[#5B707A]">
                      ID: {scanRecord.id} • {METHOD_LABELS_I18N[uiLocale][scanRecord.method]}
                    </p>
                  </div>
                  <span className="rounded-full bg-[#EEF5F0] px-2.5 py-1 text-[11px] font-semibold text-[#176B45]">
                    {scanRecord.mediaCount} file{scanRecord.mediaCount === 1 ? '' : 's'}
                  </span>
                </div>

                <div
                  className="mb-3 flex gap-1 overflow-x-auto rounded-xl bg-[#EEF5F0] p-1"
                  role="tablist"
                >
                  {(
                    [
                      { id: 'original', label: 'Original' },
                      { id: 'comparison', label: 'Comparison' },
                      { id: 'detection', label: 'Detections' },
                      { id: 'segmentation', label: 'Segmentation' },
                    ] as Array<{ id: VisualTab; label: string }>
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={visualTab === tab.id}
                      onClick={() => setVisualTab(tab.id)}
                      className={`shrink-0 flex-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                        visualTab === tab.id
                          ? 'bg-white text-[#176B45] shadow-2xs'
                          : 'text-[#4C626D] hover:text-[#142B3B]'
                      }`}
                    >
                      {locale === 'hi'
                        ? tab.id === 'original' ? 'मूल' : tab.id === 'comparison' ? 'तुलना' : tab.id === 'detection' ? 'पहचान' : 'मास्क'
                        : locale === 'mr'
                        ? tab.id === 'original' ? 'मूळ' : tab.id === 'comparison' ? 'तुलना' : tab.id === 'detection' ? 'शोध' : 'मास्क'
                        : tab.label}
                    </button>
                  ))}
                </div>

                {visualTab === 'original' ? (
                  activeMedia ? (
                    <div className="space-y-3">
                      {activeMedia.kind === 'video' ? (
                        <div className="relative flex min-h-[220px] items-center justify-center overflow-hidden rounded-xl bg-[#0B1622] p-2 ring-1 ring-[#DCE7E0]">
                          <video src={activeMedia.previewUrl} controls playsInline className="mx-auto max-h-[420px] w-auto max-w-full rounded-lg object-contain" />
                          {/* Exact same Electric-Blue / Cyan Scanning Beam as CVOverlayViewer */}
                          {runStatus === 'processing' && (
                            <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-xl">
                              <div className="absolute inset-0 bg-[#00A8FF]/[0.06]" />
                              <div className="animate-cv-blue-scan absolute left-0 right-0 h-20">
                                <div className="h-full w-full bg-gradient-to-b from-transparent via-[#00D4FF]/25 to-[#00D4FF]/60" />
                                <div className="h-[2.5px] w-full bg-[#38BDF8] shadow-[0_0_16px_4px_rgba(0,212,255,0.85)]" />
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <CVOverlayViewer
                          imageSrc={orientedSrc || activeMedia.previewUrl}
                          alt={activeMedia.name}
                          showDetections={false}
                          showContours={false}
                          isProcessing={runStatus === 'processing'}
                          cropConfirmed={isCropConfirmed}
                          detectionMessage={aiResult?.detection_message}
                        />
                      )}
                      {mediaAssets.length > 1 && (
                        <div className="flex gap-2 overflow-x-auto pb-1">
                          {mediaAssets.map((asset, idx) => (
                            <button
                              key={asset.id}
                              type="button"
                              onClick={() => {
                                setSelectedMediaIdx(idx);
                                const matchingVp = viewpointList[idx];
                                if (matchingVp) {
                                  setSelectedViewId(matchingVp.image_id || `${matchingVp.filename}_${idx}`);
                                }
                              }}
                              className={`h-14 w-16 shrink-0 overflow-hidden rounded-lg border-2 ${
                                idx === selectedMediaIdx ? 'border-[#0D9488]' : 'border-transparent opacity-75'
                              }`}
                            >
                              <img src={asset.previewUrl} alt={asset.name} className="h-full w-full object-cover" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D3E2D9] bg-[#F7FBF8] px-4 py-10 text-center">
                      {scanRecord.method === 'video' ? <Video className="h-7 w-7 text-[#5B856E]" /> : <Camera className="h-7 w-7 text-[#5B856E]" />}
                      <p className="mt-2 text-sm font-semibold text-[#142B3B]">Media preview unavailable</p>
                    </div>
                  )
                ) : hasOverlays ? (
                  visualTab === 'comparison' ? (
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div>
                        <p className="mb-1 text-[11px] font-semibold text-[#526471]">Original</p>
                        <div className="flex min-h-[200px] items-center justify-center rounded-xl bg-[#F4F7F5] p-2 ring-1 ring-[#DCE7E0]">
                          {orientedSrc ? (
                            <img
                              src={orientedSrc}
                              alt="Original"
                              className="mx-auto h-auto max-h-72 w-auto max-w-full rounded-lg object-contain"
                            />
                          ) : (
                            <span className="text-xs text-[#5D727D]">Keyframe source</span>
                          )}
                        </div>
                      </div>
                      <div>
                        <p className="mb-1 text-[11px] font-semibold text-[#0D9488]">
                          Segmentation Mask
                        </p>
                        <div className="flex min-h-[200px] items-center justify-center rounded-xl bg-[#F4F7F5] p-2 ring-1 ring-[#DCE7E0]">
                          {segmentationUri || detectionUri ? (
                            <img src={segmentationUri || detectionUri} alt="Pixel-level segmentation mask" className="mx-auto h-auto max-h-72 w-auto max-w-full rounded-lg object-contain" />
                          ) : (
                            <div className="px-4 py-8 text-center">
                              <Info className="mx-auto h-6 w-6 text-[#D97706]" />
                              <p className="mt-2 text-xs font-bold text-[#142B3B]">No Leaf Segmentation Available</p>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : visualTab === 'detection' ? (
                    orientedSrc ? (
                      <CVOverlayViewer
                        imageSrc={orientedSrc}
                        alt="Localized Detection Overlays"
                        detections={activeDetections}
                        referenceContours={activeRefContours}
                        showDetections={true}
                        showContours={true}
                        isProcessing={runStatus === 'processing'}
                        cropConfirmed={Boolean(hasOverlays)}
                        detectionMessage={
                          hasRealDetections
                            ? `${activeDetections.length} region(s) highlighted on leaf`
                            : 'No localized lesions, yellowing, or holes detected on this leaf'
                        }
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D3E2D9] bg-[#F7FBF8] px-5 py-12 text-center">
                        <Info className="h-7 w-7 text-[#D97706]" />
                        <p className="mt-2 text-sm font-bold text-[#142B3B]">No Reliable Detection Available</p>
                      </div>
                    )
                  ) : segmentationUri ? (
                    <CVOverlayViewer
                      imageSrc={segmentationUri}
                      alt="Pixel-Level Healthy, Stress & Damage Mask"
                      showDetections={false}
                      showContours={false}
                      cropConfirmed={true}
                      detectionMessage="Teal = Healthy tissue • Amber = Yellowing / stress • Red = Lesions, browning & holes"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D3E2D9] bg-[#F7FBF8] px-5 py-12 text-center">
                      <Info className="h-7 w-7 text-[#D97706]" />
                      <p className="mt-2 text-sm font-bold text-[#142B3B]">No Reliable Detection Available</p>
                      <p className="mt-1 max-w-sm text-xs text-[#5D727D]">
                        Segmentation overlays are hidden when the crop cannot be reliably confirmed.
                      </p>
                    </div>
                  )
                ) : (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#D3E2D9] bg-[#F7FBF8] px-5 py-12 text-center">
                    <Sparkles className="h-7 w-7 text-[#5B856E]" />
                    <p className="mt-2 text-sm font-bold text-[#142B3B]">Overlays appear after real model output</p>
                    <p className="mt-1 max-w-sm text-xs text-[#5D727D]">
                      AgriVision never displays fabricated bounding boxes or segmentation masks.
                    </p>
                  </div>
                )}
              </section>

              {/* 5-Step Processing Pipeline */}
              <section className="rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-[0_3px_14px_rgba(20,56,38,0.05)] sm:p-5 lg:col-span-5">
                <h2 className="mb-3 text-base font-bold text-[#142B3B]">
                  {A.pipelineHeading}
                </h2>
                <ol className="space-y-3">
                  {PIPELINE_STEPS.map((step, index) => {
                    const state = stepStates[step.id];
                    const StepIcon = step.Icon;
                    return (
                      <li key={step.id} className="flex items-start gap-3">
                        <div className="flex flex-col items-center">
                          <span
                            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${
                              state === 'done'
                                ? 'border-[#176B45] bg-[#176B45] text-white'
                                : state === 'running'
                                ? 'border-[#176B45] bg-[#E8F6EE] text-[#176B45]'
                                : state === 'unavailable'
                                ? 'border-[#E5C67A] bg-[#FFF5DA] text-[#9A6510]'
                                : state === 'failed'
                                ? 'border-red-400 bg-red-50 text-red-600'
                                : 'border-[#D4E2DA] bg-[#F7FBF8] text-[#738690]'
                            }`}
                          >
                            {state === 'done' ? <CheckCircle2 className="h-4 w-4" /> : state === 'running' ? <Loader2 className="h-4 w-4 animate-spin" /> : state === 'unavailable' ? <Info className="h-4 w-4" /> : state === 'failed' ? <XCircle className="h-4 w-4" /> : <StepIcon className="h-4 w-4" />}
                          </span>
                          {index < PIPELINE_STEPS.length - 1 && <span className="mt-1 h-4 w-px bg-[#D4E2DA]" aria-hidden="true" />}
                        </div>
                        <div className="min-w-0 flex-1 pt-0.5">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <p className="text-sm font-bold text-[#142B3B]">{PIPELINE_I18N[uiLocale][step.id].title}</p>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                state === 'done'
                                  ? 'bg-[#E3F5E9] text-[#176B45]'
                                  : state === 'running'
                                  ? 'bg-[#E8F6EE] text-[#176B45]'
                                  : state === 'unavailable'
                                  ? 'bg-[#FFF3D1] text-[#7A4B11]'
                                  : state === 'failed'
                                  ? 'bg-red-50 text-red-700'
                                  : 'bg-[#F1F5F3] text-[#647882]'
                              }`}
                            >
                              {STEP_STATE_I18N[uiLocale][state]}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs leading-snug text-[#5B707A]">{PIPELINE_I18N[uiLocale][step.id].description}</p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>
            </div>

            {/* Real AI Findings & AgriVision Reasoning */}
            {aiResult && (
              <section className="rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-[0_3px_14px_rgba(20,56,38,0.05)] sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-base font-bold text-[#142B3B]">
                    <Sparkles className="h-5 w-5 text-[#176B45]" />
                    {A.assessmentHeading}
                  </h2>
                  <span className="rounded-full bg-[#E3F5E9] px-2.5 py-0.5 text-[11px] font-semibold text-[#176B45]">
                    {isCropConfirmed ? 'Verified Crop Model' : 'Supplementary Visual Assessment'}
                  </span>
                </div>

                {/* Universal Input Type, Geospatial & Field Indices */}
                {aiResult.input_type_detection && (
                  <div className="rounded-xl border border-[#D4E8DC] bg-[#F1FAF4] p-3.5 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-bold text-[#142B3B]">
                        Auto-Detected Input:{' '}
                        <span className="text-[#0D9488]">
                          {aiResult.input_type_detection.input_type === 'leaf_photo'
                            ? 'Crop Leaf Photo'
                            : aiResult.input_type_detection.input_type === 'drone_aerial'
                            ? 'Drone / Aerial Imagery'
                            : 'Satellite / Overhead Imagery'}
                        </span>
                      </p>
                      <span className="rounded-full bg-white px-2.5 py-0.5 text-[10px] font-semibold uppercase text-[#0F766E] ring-1 ring-[#99F6E4]">
                        {aiResult.input_type_detection.confidence} confidence
                      </span>
                    </div>
                    {aiResult.field_indices && (
                      <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-4">
                        <div className="rounded-lg bg-white px-2.5 py-2 text-center ring-1 ring-[#DCE7E0]">
                          <p className="text-[10px] text-[#5B707A]">Canopy Cover</p>
                          <p className="font-bold text-[#0F766E]">{aiResult.field_indices.canopy_coverage_percent}%</p>
                        </div>
                        <div className="rounded-lg bg-white px-2.5 py-2 text-center ring-1 ring-[#DCE7E0]">
                          <p className="text-[10px] text-[#5B707A]">Uniformity</p>
                          <p className="font-bold text-[#142B3B]">{aiResult.field_indices.spatial_uniformity_percent}%</p>
                        </div>
                        <div className="rounded-lg bg-white px-2.5 py-2 text-center ring-1 ring-[#DCE7E0]">
                          <p className="text-[10px] text-[#5B707A]">ExG (RGB)</p>
                          <p className="font-bold text-[#0F766E]">{aiResult.field_indices.mean_exg_normalized}</p>
                        </div>
                        <div className="rounded-lg bg-white px-2.5 py-2 text-center ring-1 ring-[#DCE7E0]">
                          <p className="text-[10px] text-[#5B707A]">VARI (RGB Proxy)</p>
                          <p className="font-bold text-[#D97706]">{aiResult.field_indices.mean_vari_rgb_proxy}</p>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Dedicated Field-Level Analysis Card (for wide-field / landscape RGB photos) */}
                {(() => {
                  const activeFieldAnalysis =
                    selectedViewEntry?.field_analysis ?? (aiResult as any)?.field_analysis ?? null;
                  const activeFieldIndices =
                    selectedViewEntry?.field_indices ?? (aiResult as any)?.field_indices ?? null;
                  if (!activeFieldAnalysis) return null;
                  const gridCovs: number[] = Array.isArray(activeFieldAnalysis.grid_zone_coverages_percent)
                    ? activeFieldAnalysis.grid_zone_coverages_percent
                    : [];
                  return (
                    <div className="space-y-3 rounded-xl border border-[#CBE4D4] bg-[#F1FAF4] p-4 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-[#142B3B]">
                            Field-Level Analysis (Ground Zone — Sky Excluded)
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#3B5563]">
                            Separate field-level pipeline • Leaf-damage detection was not run on this landscape image.
                          </p>
                        </div>
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold text-amber-800">
                          True NDVI: Unavailable (RGB Only)
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        <div className="rounded-lg border border-[#DCE7E0] bg-white p-2.5">
                          <p className="text-[10px] font-semibold uppercase text-[#526471]">Crop Coverage</p>
                          <p className="mt-0.5 text-lg font-extrabold text-[#176B45]">
                            {activeFieldAnalysis.crop_coverage_percent}%
                          </p>
                        </div>
                        <div className="rounded-lg border border-[#DCE7E0] bg-white p-2.5">
                          <p className="text-[10px] font-semibold uppercase text-[#526471]">Bare / Non-Green</p>
                          <p className="mt-0.5 text-lg font-extrabold text-[#B45309]">
                            {activeFieldAnalysis.bare_or_non_green_ground_percent}%
                          </p>
                        </div>
                        <div className="rounded-lg border border-[#DCE7E0] bg-white p-2.5">
                          <p className="text-[10px] font-semibold uppercase text-[#526471]">Distribution</p>
                          <p className="mt-0.5 text-sm font-extrabold capitalize text-[#142B3B]">
                            {String(activeFieldAnalysis.vegetation_distribution || '').replace('_', ' ')}
                          </p>
                        </div>
                        <div className="rounded-lg border border-[#DCE7E0] bg-white p-2.5">
                          <p className="text-[10px] font-semibold uppercase text-[#526471]">Uniformity</p>
                          <p className="mt-0.5 text-lg font-extrabold text-[#142B3B]">
                            {activeFieldAnalysis.spatial_uniformity_percent}%
                          </p>
                        </div>
                      </div>

                      {gridCovs.length > 0 && (
                        <div>
                          <p className="mb-1.5 text-[11px] font-bold text-[#142B3B]">
                            Spatial Vegetation Grid (3×4 Ground Zones, {activeFieldAnalysis.sparse_ground_zones_count}/{activeFieldAnalysis.total_ground_zones} sparse)
                          </p>
                          <div className="grid grid-cols-4 gap-1.5">
                            {gridCovs.map((cov, idx) => (
                              <div
                                key={`grid_${idx}`}
                                className={`rounded-md border px-2 py-1.5 text-center font-bold ${
                                  cov < 35
                                    ? 'border-amber-300 bg-amber-100 text-amber-900'
                                    : cov < 70
                                    ? 'border-teal-200 bg-teal-50 text-teal-900'
                                    : 'border-emerald-300 bg-emerald-100 text-emerald-900'
                                }`}
                              >
                                {cov}%
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {activeFieldIndices && (
                        <div className="rounded-lg border border-[#DCE7E0] bg-white px-3 py-2 text-[11px] text-[#3B5563]">
                          <strong>RGB Proxy Indices (NOT NDVI):</strong>{' '}
                          ExG = <strong>{activeFieldIndices.mean_exg_normalized ?? '—'}</strong> •{' '}
                          VARI = <strong>{activeFieldIndices.mean_vari_rgb_proxy ?? '—'}</strong> •{' '}
                          True NDVI = <strong>Unavailable</strong> (requires Red + NIR bands)
                        </div>
                      )}

                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <div className="rounded-lg border border-[#DCE7E0] bg-white p-3">
                          <p className="font-bold text-[#176B45]">Observable Findings</p>
                          <ul className="mt-1 list-disc space-y-1 pl-4 text-[11px] text-[#2E4350]">
                            {(activeFieldAnalysis.observable_findings || []).map((f: string, i: number) => (
                              <li key={i}>{f}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3">
                          <p className="font-bold text-[#92400E]">Unavailable Information</p>
                          <ul className="mt-1 list-disc space-y-1 pl-4 text-[11px] text-[#78350F]">
                            {(activeFieldAnalysis.unavailable_information || []).map((u: string, i: number) => (
                              <li key={i}>{u}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Top Predictions (hidden when unconfirmed!) + Stress Assessment */}
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-[#E6EFEA] bg-[#FAFCFB] p-3.5">
                    <p className="text-xs font-bold text-[#142B3B] mb-2">
                      Health Assessment Status
                    </p>
                    <div className="space-y-1.5 text-xs text-[#145537]">
                      {(aiResult.farmer_selected_crop || aiResult.user_selected_crop || scanRecord?.cropType) ? (
                        <p className="font-semibold text-[#142B3B]">
                          Farmer-selected crop: {aiResult.farmer_selected_crop || aiResult.user_selected_crop || scanRecord?.cropType}
                        </p>
                      ) : null}
                      <p className="text-[11px] leading-relaxed text-[#425763]">
                        Status: <strong className="text-[#142B3B]">{aiResult.health_status || aiResult.condition}</strong>
                        {aiResult.severity ? <> • Severity: <strong className="capitalize">{aiResult.severity}</strong></> : null}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#E6EFEA] bg-[#FAFCFB] p-3.5 text-xs space-y-1.5">
                    <p className="font-bold text-[#142B3B]">Visual Screening & Quality</p>
                    <p>Stress Level: <strong className="capitalize">{aiResult.stress_assessment.stress_level}</strong> ({aiResult.stress_assessment.stress_ratio_percent}%)</p>
                    <p>Chlorosis (Yellowing): <strong>{aiResult.stress_assessment.chlorosis_percent}%</strong> • Necrosis (Browning): <strong>{aiResult.stress_assessment.necrosis_percent}%</strong></p>
                    {aiResult.quality?.quality_score != null && (
                      <p>Image Quality: <strong>{aiResult.quality.quality_score}/100</strong> ({aiResult.quality.is_sharp ? 'Sharp focus' : 'Slightly blurry'})</p>
                    )}
                    {isCropConfirmed && aiResult.detections.length === 0 ? (
                      <p className="text-[#0D9488] font-medium">No localized stress or lesion regions detected inside the leaf area.</p>
                    ) : null}
                    {aiResult.pest_screening && <p className="text-[#526471]">{aiResult.pest_screening.note}</p>}
                  </div>
                </div>

                {/* Video Temporal Timeline with Per-Frame Overlays */}
                {aiResult.temporal_comparison && (
                  <div className="space-y-3 rounded-xl border border-[#D4E8DC] bg-[#F1FAF4] p-3.5 text-xs">
                    <div>
                      <p className="font-bold text-[#142B3B]">
                        Video Frame-by-Frame Analysis • {aiResult.video_metadata?.frames_analyzed} frames analyzed
                      </p>
                      <p className="mt-1 text-[#2E4B3B]">
                        Trend: <strong className="capitalize">{aiResult.temporal_comparison.trend.replace(/_/g, ' ')}</strong> • Frame Agreement: <strong>{aiResult.temporal_comparison.frame_agreement}</strong> • Health Range: <strong>{aiResult.temporal_comparison.min_health_score}–{aiResult.temporal_comparison.max_health_score}</strong>
                      </p>
                    </div>
                    {aiResult.timeline && aiResult.timeline.length > 0 && (
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                        {aiResult.timeline.map((fr: any) => (
                          <div key={fr.frame_index} className="overflow-hidden rounded-lg border border-[#D4E8DC] bg-white">
                            {fr.visual_evidence?.detection_overlay_uri ? (
                              <img
                                src={fr.visual_evidence.detection_overlay_uri}
                                alt={`Frame at ${fr.timestamp_seconds}s`}
                                className="h-24 w-full bg-[#14231C] object-contain"
                              />
                            ) : null}
                            <div className="p-2 text-[11px] leading-snug">
                              <p className="font-bold text-[#142B3B]">
                                {fr.timestamp_seconds}s • {fr.health_status || (fr.health_score != null ? `${fr.health_score}/100` : 'Frame')}
                              </p>
                              <p className="truncate text-[#425763]">{fr.condition}</p>
                              <p className="text-[10px] text-[#60747E]">
                                Stress {fr.stress_ratio_percent ?? 0}% • {fr.detections_count ?? 0} region{(fr.detections_count ?? 0) === 1 ? '' : 's'}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Multi-Image Interactive Selector & Individual Viewpoint Breakdown */}
                {aiResult.viewpoint_results && aiResult.viewpoint_results.length > 0 && (
                  <div className="space-y-3 rounded-xl border border-[#D4E8DC] bg-[#F1FAF4] p-3.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-bold text-[#142B3B]">
                          Multi-Image Results ({aiResult.viewpoint_results.length} uploaded)
                        </p>
                        {aiResult.viewpoint_agreement && (
                          <p className="mt-0.5 text-[#2E4B3B]">
                            Combined Agreement: <strong>{aiResult.viewpoint_agreement.agreeing_views}/{aiResult.viewpoint_agreement.total_views}</strong> viewpoints ({Math.round(aiResult.viewpoint_agreement.agreement_ratio * 100)}%)
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedViewId(null)}
                        className={`rounded-full border px-3 py-1 text-[11px] font-semibold transition ${
                          selectedViewId === null
                            ? 'border-[#176B45] bg-[#176B45] text-white'
                            : 'border-[#B9D5C4] bg-white text-[#176B45] hover:bg-[#E8F6EE]'
                        }`}
                      >
                        Combined Scan Summary
                      </button>
                    </div>

                    {/* Selectable thumbnail strip (up to 10 images) */}
                    <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Uploaded scan images">
                      {aiResult.viewpoint_results.map((vp: any, idx) => {
                        const vpId = vp.image_id || `${vp.filename}_${idx}`;
                        const vpStatus = vp.status || 'completed';
                        const isSelected = selectedViewId === vpId;
                        const thumbUrl =
                          vp.visual_evidence?.detection_overlay_uri ||
                          vp.visual_evidence?.original_oriented_uri ||
                          mediaAssets[idx]?.previewUrl ||
                          null;
                        return (
                          <button
                            key={vpId}
                            type="button"
                            role="tab"
                            aria-selected={isSelected}
                            onClick={() => {
                              setSelectedViewId(vpId);
                              if (idx < mediaAssets.length) setSelectedMediaIdx(idx);
                            }}
                            className={`flex w-28 shrink-0 flex-col overflow-hidden rounded-lg border text-left transition ${
                              isSelected
                                ? 'border-[#176B45] ring-2 ring-[#176B45]/30 bg-white'
                                : vpStatus === 'failed'
                                ? 'border-red-300 bg-red-50/50 hover:border-red-400'
                                : vpStatus === 'duplicate'
                                ? 'border-slate-300 bg-slate-50 hover:border-slate-400'
                                : 'border-[#D4E8DC] bg-white hover:border-[#176B45]'
                            }`}
                          >
                            {thumbUrl ? (
                              <img src={thumbUrl} alt={vp.filename} className="h-16 w-full bg-[#14231C] object-contain" />
                            ) : (
                              <div className="flex h-16 w-full items-center justify-center bg-[#EEF3F0] text-[10px] font-semibold text-[#5B707A]">
                                {vpStatus === 'failed' ? 'Failed' : vpStatus === 'duplicate' ? 'Duplicate' : 'No Preview'}
                              </div>
                            )}
                            <div className="px-2 py-1 text-[10px]">
                              <p className="truncate font-bold text-[#142B3B]">Image {idx + 1}</p>
                              <p className="truncate text-[#526471]">
                                {vpStatus === 'failed'
                                  ? 'Failed'
                                  : vpStatus === 'duplicate'
                                  ? 'Duplicate'
                                  : vp.condition}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* Focused Individual Image Detail Panel */}
                    {selectedViewEntry && (() => {
                      const vp: any = selectedViewEntry;
                      const vpIdx = Math.max(0, viewpointList.indexOf(vp));
                      const vpStatus = vp.status || 'completed';
                      const fullUrl =
                        vp.visual_evidence?.detection_overlay_uri ||
                        vp.visual_evidence?.original_oriented_uri ||
                        mediaAssets[vpIdx]?.previewUrl ||
                        null;
                      return (
                        <div className="grid gap-3 rounded-xl border border-[#176B45]/30 bg-white p-3 sm:grid-cols-12 sm:items-start">
                          <div className="overflow-hidden rounded-lg border border-[#DCE7E0] bg-[#14231C] sm:col-span-5">
                            {fullUrl ? (
                              <img src={fullUrl} alt={vp.filename} className="h-44 w-full object-contain" />
                            ) : (
                              <div className="flex h-44 items-center justify-center px-3 text-center text-xs text-[#DCE7E0]">
                                No image preview available for this record.
                              </div>
                            )}
                          </div>
                          <div className="space-y-1.5 sm:col-span-7">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded-full bg-[#E8F6EE] px-2 py-0.5 text-[10px] font-bold text-[#176B45]">
                                Individual Image Finding • #{vpIdx + 1}
                              </span>
                              {vpStatus === 'failed' && (
                                <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">Failed</span>
                              )}
                              {vpStatus === 'duplicate' && (
                                <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700">Duplicate</span>
                              )}
                            </div>
                            <p className="text-sm font-bold text-[#142B3B]">{vp.filename}</p>
                            {vpStatus === 'completed' ? (
                              <>
                                {vp.crop_confirmed && vp.crop_identification ? (
                                  <p className="text-[#2E4B3B]">
                                    <strong>Farmer-selected crop:</strong> {vp.crop_identification}
                                  </p>
                                ) : null}
                                <p className="text-[#2E4B3B]">
                                  <strong>Condition:</strong> {vp.condition}
                                </p>
                                <p className="text-[#526471]">
                                  Status: <strong>{vp.health_status || (vp.is_healthy ? 'Healthy' : 'Inconclusive')}</strong>
                                  {vp.severity && vp.severity !== 'none' ? <> • Severity: <strong className="capitalize">{vp.severity}</strong></> : null}
                                  {vp.assessment_confidence_level ? <> • Assessment Confidence: <strong className="capitalize">{vp.assessment_confidence_level}</strong></> : null}
                                </p>
                                <p className="text-[11px] text-[#60747E]">
                                  Visible Stress: {vp.stress_ratio_percent ?? 0}% • Detections: {vp.detections_count ?? 0}
                                </p>
                                {vp.gemini_explanation?.summary && (
                                  <p className="text-[11px] leading-relaxed text-[#2E4B3B]">
                                    {vp.gemini_explanation.summary}
                                  </p>
                                )}
                                {vp.detection_message && (
                                  <p className="rounded-lg bg-[#F4F8F6] px-2.5 py-1.5 text-[11px] text-[#3B5563]">
                                    {vp.detection_message}
                                  </p>
                                )}
                              </>
                            ) : (
                              <p className="rounded-lg bg-red-50 px-2.5 py-2 text-xs text-red-800">
                                {vp.error || vp.detection_message}
                              </p>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* AgriVision AI Assessment */}
                {aiResult.gemini_explanation?.available ? (
                  <div className="rounded-xl border border-[#BFE3CC] bg-[#EDF8F1] p-4 text-xs leading-relaxed text-[#1B4230] space-y-2.5">
                    <p className="font-bold text-[#176B45]">
                      AgriVision Assessment Summary
                    </p>
                    {aiResult.gemini_explanation.summary && <p className="text-[13px]">{aiResult.gemini_explanation.summary}</p>}
                    {aiResult.gemini_explanation.visible_symptoms && aiResult.gemini_explanation.visible_symptoms.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {aiResult.gemini_explanation.visible_symptoms.map((sym, i) => (
                          <span key={i} className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#145537] ring-1 ring-[#BFE3CC]">
                            {sym}
                          </span>
                        ))}
                      </div>
                    )}
                    {aiResult.gemini_explanation.reasoning && <p className="text-[#2D5A45]">{aiResult.gemini_explanation.reasoning}</p>}
                    {aiResult.gemini_explanation.recommendations.length > 0 && (
                      <ul className="list-disc pl-4 space-y-1">
                        {aiResult.gemini_explanation.recommendations.map((rec, i) => (
                          <li key={i}>{rec}</li>
                        ))}
                      </ul>
                    )}
                    {aiResult.gemini_explanation.when_to_consult_expert && (
                      <p className="text-[11px] italic text-[#2D5A45]">{aiResult.gemini_explanation.when_to_consult_expert}</p>
                    )}
                  </div>
                ) : aiResult.gemini_explanation?.error ? (
                  <div className="flex items-start gap-2 rounded-xl border border-[#E7D4A3] bg-[#FFF8E6] p-3 text-xs text-[#6E4713]">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#B47A1E]" />
                    <span>Detailed AI summary is temporarily unavailable. Visual screening findings above are still valid.</span>
                  </div>
                ) : null}

                {/* Expandable Technical Details (keeps main screen clean for farmers) */}
                <details className="rounded-xl border border-[#E4EDE7] bg-[#FAFCFB] p-3.5 text-[11px] text-[#526471]">
                  <summary className="cursor-pointer font-bold text-[#142B3B]">
                    {A.techDetails}
                  </summary>
                  <div className="mt-2 space-y-1.5">
                    <p>
                      Pipeline: <strong>{aiResult.engine}</strong>
                      {aiResult.image_dimensions
                        ? ` • Image: ${aiResult.image_dimensions.width}×${aiResult.image_dimensions.height}px (${aiResult.orientation || 'auto'})`
                        : ''}
                    </p>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {aiResult.limitations.map((lim, i) => (
                        <li key={i}>{lim}</li>
                      ))}
                    </ul>
                  </div>
                </details>
              </section>
            )}

            {/* Available Context */}
            <section className="rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-[0_3px_14px_rgba(20,56,38,0.05)] sm:p-5">
              <h2 className="mb-3 text-base font-bold text-[#142B3B]">
                {A.contextHeading}
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <ContextTile
                  icon={<Leaf className="h-4 w-4 text-[#176B45]" />}
                  label={A.cropStageLabel}
                  value={[scanRecord.cropType || linkedField?.cropType || '—', scanRecord.growthStage || linkedField?.growthStage || null].filter(Boolean).join(' • ')}
                />
                <ContextTile
                  icon={<MapPin className="h-4 w-4 text-[#176B45]" />}
                  label={A.farmFieldLabel}
                  value={allAssociations.length > 0 ? allAssociations.join(', ') : A.notLinked}
                />
                <ContextTile
                  icon={<Clock className="h-4 w-4 text-[#176B45]" />}
                  label={A.submittedLabel}
                  value={formatRelativeDate(scanRecord.createdAt)}
                />
                <ContextTile
                  icon={<Calendar className="h-4 w-4 text-[#176B45]" />}
                  label={A.plantingLabel}
                  value={linkedField?.plantingDate ? formatShortDate(linkedField.plantingDate) : A.notRecorded}
                />
              </div>
            </section>

            {/* Live Open-Meteo Environmental Intelligence */}
            <EnvironmentalCard
              farmId={linkedFarm?.id ?? null}
              location={linkedFarm?.location ?? null}
              previewMode={previewMode}
            />

            {/* Primary Action: View Crop Health Report */}
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <Link
                to={previewMode ? `/scan?preview=1` : `/scan`}
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[#CADBD1] bg-white px-5 py-3 text-sm font-semibold text-[#172B3A] transition hover:border-[#176B45] hover:text-[#176B45]"
              >
                <ArrowLeft className="h-4 w-4" />
                {A.backToScan}
              </Link>
              <button
                type="button"
                onClick={() =>
                  navigate(
                    previewMode
                      ? `/reports/${encodeURIComponent(scanRecord.id)}?preview=1`
                      : `/reports/${encodeURIComponent(scanRecord.id)}`
                  )
                }
                className="inline-flex items-center justify-center gap-2 rounded-full bg-[#176B45] px-6 py-3 text-sm font-bold text-white shadow-[0_8px_20px_rgba(23,107,69,0.25)] transition hover:bg-[#125637]"
              >
                <FileText className="h-4 w-4" />
                {A.viewReport}
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function ContextTile({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-[#E6EFEA] bg-[#FAFCFB] p-3">
      <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#5B707A]">
        {icon}
        {label}
      </p>
      <p className="mt-1 truncate text-xs font-bold text-[#142B3B] sm:text-sm">
        {value}
      </p>
    </div>
  );
}
