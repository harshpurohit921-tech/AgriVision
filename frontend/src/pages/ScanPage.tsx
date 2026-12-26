import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  BarChart2,
  Camera,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Focus,
  HelpCircle,
  ImagePlus,
  Info,
  Leaf,
  Lightbulb,
  MapPin,
  Maximize2,
  Minimize2,
  Plus,
  RefreshCw,
  StickyNote,
  Sun,
  SwitchCamera,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { TRANSLATIONS } from '../lib/i18n';
import { SCAN_TEXT, pickLocale, translateCrop, translateGrowthStage } from '../lib/uiText';
import { supabase } from '../lib/supabase';
import { API_BASE_URL, getAccessToken } from '../lib/api';
import { deleteCropMedia, uploadCropMedia } from '../lib/storage';
import {
  CROP_TYPES,
  GROWTH_STAGES,
  MAX_IMAGE_SIZE_BYTES,
  MAX_MULTI_IMAGES,
  MAX_VIDEO_SIZE_BYTES,
  createThumbnailDataUrl,
  formatFileSize,
  formatRelativeDate,
  getCachedWorkspaceData,
  loadWorkspaceData,
  makeId,
  saveScanFarmLinks,
  writeLocalWorkspace,
  type AgriVisionWorkspaceData,
  type FarmRecord,
  type ScanMethod,
  type ScanRecord,
} from '../lib/farmData';
import { AppNavigation, type NavItemId } from '../components/BottomNav';
import { Modal } from '../components/Modal';
import { cloneMediaAssets, saveScanSession } from '../lib/scanSession';
import agriLogo from '../assets/agrivision-logo.png';
import cropHeroImg from '../assets/crop-hero.jpg';

interface SelectedMediaItem {
  id: string;
  file: File;
  previewUrl: string;
  kind: 'image' | 'video';
}

const ALLOWED_IMAGE_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/tiff',
  'image/x-tiff',
];

const ALLOWED_VIDEO_TYPES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/mov',
];

const METHOD_LABELS: Record<ScanMethod, string> = {
  single: 'Single Image',
  multiple: 'Multiple Images',
  live: 'Live Scan',
  video: 'Video Analysis',
};

export function ScanPage() {
  const { user, session, loading, locale, displayName, signOut } = useAuth();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const t = TRANSLATIONS[locale];
  const S = pickLocale(SCAN_TEXT as any, locale) as NonNullable<typeof SCAN_TEXT.en>;

  const previewMode = searchParams.get('preview') === '1';

  const [workspace, setWorkspace] = useState<AgriVisionWorkspaceData>(
    () =>
      getCachedWorkspaceData(user?.id ?? null, previewMode) ?? {
        farms: [],
        observations: [],
        scans: [],
        source: previewMode ? 'sample' : 'local',
      }
  );
  const [dataLoading, setDataLoading] = useState(
    () => !getCachedWorkspaceData(user?.id ?? null, previewMode)
  );

  const [method, setMethod] = useState<ScanMethod>('single');
  const [media, setMedia] = useState<SelectedMediaItem[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Live camera state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [liveAutoScan, setLiveAutoScan] = useState(false);
  const [liveBusy, setLiveBusy] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [liveDetections, setLiveDetections] = useState<
    Array<{
      label: string;
      kind: string;
      bbox_norm: number[];
      area_percent: number;
    }>
  >([]);
  const [liveFeedback, setLiveFeedback] = useState<{
    crop: string;
    condition: string;
    healthScore: number | null;
    stressLevel: string;
    stressPct: number;
    confidence: number | null;
    guidance: string[];
  } | null>(null);
  const [videoBox, setVideoBox] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const scannerRootRef = useRef<HTMLDivElement | null>(null);
  const videoContainerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const liveTimerRef = useRef<number | null>(null);

  // File input refs
  const singleInputRef = useRef<HTMLInputElement | null>(null);
  const multiInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  // Optional crop details
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [cropType, setCropType] = useState('');
  const [selectedFieldKey, setSelectedFieldKey] = useState(''); // "farmId::fieldId" or "farmId::"
  const [extraFieldKeys, setExtraFieldKeys] = useState<string[]>([]);
  const [growthStage, setGrowthStage] = useState('');
  const [note, setNote] = useState('');

  // Tips, Help, Modals
  const [tipsOpen, setTipsOpen] = useState(true);
  const [helpOpen, setHelpOpen] = useState(false);
  const [analysisModal, setAnalysisModal] = useState<'not_configured' | null>(null);
  const [moduleModal, setModuleModal] = useState<string | null>(null);
  const [profileModal, setProfileModal] = useState(false);
  const [savingScan, setSavingScan] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Guard live route
  useEffect(() => {
    if (!previewMode && !loading && !session) {
      navigate('/login', { replace: true });
    }
  }, [previewMode, loading, session, navigate]);

  // Load farms/fields/scans for dropdown & recent scans
  useEffect(() => {
    if (!previewMode && !user) return;
    let active = true;
    const cached = getCachedWorkspaceData(user?.id ?? null, previewMode);
    if (cached) {
      setWorkspace(cached);
      setDataLoading(false);
    } else {
      setDataLoading(true);
    }
    loadWorkspaceData(user?.id ?? null, previewMode)
      .then((loaded) => {
        if (active) {
          setWorkspace(loaded);
          setDataLoading(false);
        }
      })
      .catch(() => {
        if (active) setDataLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.id, previewMode]);

  // Cleanup object URLs and camera stream on unmount
  const mediaRef = useRef<SelectedMediaItem[]>([]);
  mediaRef.current = media;
  useEffect(() => {
    return () => {
      mediaRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl));
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  // Keep stream bound when video element mounts
  useEffect(() => {
    if (cameraActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [cameraActive]);

  // Track native fullscreen changes cleanly
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Recompute rendered video content rect (for object-contain) so normalized boxes align accurately
  useEffect(() => {
    if (!cameraActive) {
      setVideoBox(null);
      return;
    }
    const updateRect = () => {
      const container = videoContainerRef.current;
      const video = videoRef.current;
      if (!container || !video || !video.videoWidth || !video.videoHeight) {
        return;
      }
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      const vr = video.videoWidth / video.videoHeight;
      const cr = cw / Math.max(1, ch);
      let width = cw;
      let height = ch;
      let left = 0;
      let top = 0;
      if (vr > cr) {
        height = cw / vr;
        top = (ch - height) / 2;
      } else {
        width = ch * vr;
        left = (cw - width) / 2;
      }
      setVideoBox({ left, top, width, height });
    };
    const video = videoRef.current;
    video?.addEventListener('loadedmetadata', updateRect);
    window.addEventListener('resize', updateRect);
    const id = window.setInterval(updateRect, 500);
    updateRect();
    return () => {
      video?.removeEventListener('loadedmetadata', updateRect);
      window.removeEventListener('resize', updateRect);
      window.clearInterval(id);
    };
  }, [cameraActive]);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (scannerRootRef.current?.requestFullscreen) {
        await scannerRootRef.current.requestFullscreen();
      }
    } catch {
      // Browser may block fullscreen API; fixed-inset HUD still covers viewport cleanly
    }
  };

  const stopCamera = () => {
    if (liveTimerRef.current !== null) {
      window.clearInterval(liveTimerRef.current);
      liveTimerRef.current = null;
    }
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setLiveFeedback(null);
    setLiveDetections([]);
    setLiveBusy(false);
  };

  // Continuous real-time frame analysis while Live Camera is active & Auto-Scan is enabled
  useEffect(() => {
    if (!cameraActive || !liveAutoScan || previewMode) {
      if (liveTimerRef.current !== null) {
        window.clearInterval(liveTimerRef.current);
        liveTimerRef.current = null;
      }
      setLiveDetections([]);
      setLiveFeedback(null);
      return;
    }

    let inFlight = false;
    const sampleFrame = async () => {
      if (inFlight) return;
      const video = videoRef.current;
      if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;

      const token = await getAccessToken();
      if (!token) return;

      const canvas = document.createElement('canvas');
      canvas.width = Math.min(640, video.videoWidth);
      canvas.height = Math.round((canvas.width / video.videoWidth) * video.videoHeight);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      inFlight = true;
      setLiveBusy(true);
      canvas.toBlob(
        async (blob) => {
          if (!blob) {
            inFlight = false;
            setLiveBusy(false);
            return;
          }
          try {
            const form = new FormData();
            form.append('file', new File([blob], 'live_frame.jpg', { type: 'image/jpeg' }));
            if (cropType) form.append('crop_type', cropType);
            form.append('include_gemini', 'true');
            const res = await fetch(`${API_BASE_URL}/api/v1/ai/analyze/live`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}` },
              body: form,
            });
            if (res.ok) {
              const json = await res.json();
              const d = json?.data;
              if (d) {
                setLiveFeedback({
                  crop: String(d.crop_identification ?? ''),
                  condition: String(d.condition ?? ''),
                  healthScore: typeof d.health_score === 'number' ? d.health_score : null,
                  stressLevel: String(d.stress_assessment?.stress_level ?? 'none'),
                  stressPct: Number(d.stress_assessment?.stress_ratio_percent ?? 0),
                  confidence: typeof d.confidence === 'number' ? d.confidence : null,
                  guidance: Array.isArray(d.live_guidance) ? d.live_guidance.map(String) : [],
                });
                setLiveDetections(
                  d.leaf_detected === false || !Array.isArray(d.detections)
                    ? []
                    : d.detections.filter(
                        (item: { bbox_norm?: unknown }) =>
                          Array.isArray(item?.bbox_norm) && item.bbox_norm.length === 4
                      )
                );
              }
            }
          } catch {
            // Silent transient retry on next frame tick
          } finally {
            inFlight = false;
            setLiveBusy(false);
          }
        },
        'image/jpeg',
        0.8
      );
    };

    const timer = window.setInterval(sampleFrame, 3000);
    liveTimerRef.current = timer;
    void sampleFrame();
    return () => {
      window.clearInterval(timer);
      liveTimerRef.current = null;
    };
  }, [cameraActive, liveAutoScan, previewMode, cropType]);

  const startCamera = async (requestedFacing: 'environment' | 'user' = facingMode) => {
    setMethod('live');
    setUploadError(null);
    setCameraError(null);
    stopCamera();

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraError(
        'Camera access is not supported in this browser or requires a secure (HTTPS / localhost) connection.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: requestedFacing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setFacingMode(requestedFacing);
      setCameraActive(true);
    } catch (err) {
      const domName = err instanceof Error ? err.name : '';
      if (domName === 'NotAllowedError' || domName === 'PermissionDeniedError') {
        setCameraError(
          'Camera permission was denied. Please allow camera access in your browser settings and try again.'
        );
      } else if (domName === 'NotFoundError' || domName === 'DevicesNotFoundError') {
        setCameraError(
          'No camera was detected on this device. You can upload a crop image instead.'
        );
      } else {
        setCameraError(
          'Could not start the live camera. Please check if another app is using it.'
        );
      }
    }
  };

  const captureFrameFromCamera = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setCameraError('Camera stream is not ready yet. Please wait a moment and try again.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setCameraError('Could not capture a photo frame from the camera.');
          return;
        }
        const filename = `live_scan_${Date.now()}.jpg`;
        const file = new File([blob], filename, { type: 'image/jpeg' });
        const previewUrl = URL.createObjectURL(file);
        // Replace previous live capture or append if user captured multiple
        setMedia((prev) => {
          const onlyImages = prev.filter((item) => item.kind === 'image');
          if (onlyImages.length >= MAX_MULTI_IMAGES) {
            URL.revokeObjectURL(previewUrl);
            setUploadError(`Maximum ${MAX_MULTI_IMAGES} images allowed per scan.`);
            return prev;
          }
          // Revoke any video URLs being replaced
          prev
            .filter((item) => item.kind === 'video')
            .forEach((item) => URL.revokeObjectURL(item.previewUrl));
          return [...onlyImages, { id: makeId('media'), file, previewUrl, kind: 'image' }];
        });
        setStatusMessage('Photo captured from live camera.');
        stopCamera();
      },
      'image/jpeg',
      0.9
    );
  };

  const clearMedia = () => {
    media.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setMedia([]);
    setUploadError(null);
    setStatusMessage(null);
  };

  const removeMediaItem = (id: string) => {
    setMedia((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.id !== id);
    });
    setUploadError(null);
  };

  const validateImageFiles = (files: File[]): { valid: File[]; errors: string[] } => {
    const valid: File[] = [];
    const errors: string[] = [];
    for (const file of files) {
      const okType =
        ALLOWED_IMAGE_TYPES.includes(file.type.toLowerCase()) ||
        /\.(jpe?g|png|webp|heic|heif|tiff?)$/i.test(file.name);
      if (!okType) {
        errors.push(`"${file.name}" is not a supported image format (JPG, PNG, WebP, HEIC, TIFF).`);
        continue;
      }
      if (file.size > MAX_IMAGE_SIZE_BYTES) {
        errors.push(`"${file.name}" exceeds the 15 MB image limit.`);
        continue;
      }
      valid.push(file);
    }
    return { valid, errors };
  };

  const handleSingleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    stopCamera();
    setMethod('single');
    setStatusMessage(null);

    const { valid, errors } = validateImageFiles([file]);
    if (errors.length > 0) {
      setUploadError(errors[0]);
      return;
    }
    setUploadError(null);
    media.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setMedia([
      {
        id: makeId('media'),
        file: valid[0],
        previewUrl: URL.createObjectURL(valid[0]),
        kind: 'image',
      },
    ]);
  };

  const handleMultipleImagesChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (fileList.length === 0) return;
    stopCamera();
    setMethod('multiple');
    setStatusMessage(null);

    const { valid, errors } = validateImageFiles(fileList);
    const existingImages = media.filter((item) => item.kind === 'image');
    const remainingSlots = MAX_MULTI_IMAGES - existingImages.length;

    if (remainingSlots <= 0) {
      setUploadError(`You can upload up to ${MAX_MULTI_IMAGES} images per scan.`);
      return;
    }

    const accepted = valid.slice(0, remainingSlots);
    const nextErrors = [...errors];
    if (valid.length > remainingSlots) {
      nextErrors.push(
        `Only ${remainingSlots} more image(s) could be added (limit: ${MAX_MULTI_IMAGES}).`
      );
    }

    setUploadError(nextErrors.length > 0 ? nextErrors.join(' ') : null);
    if (accepted.length === 0) return;

    // Drop any video if switching to images
    media
      .filter((item) => item.kind === 'video')
      .forEach((item) => URL.revokeObjectURL(item.previewUrl));

    setMedia([
      ...existingImages,
      ...accepted.map((file) => ({
        id: makeId('media'),
        file,
        previewUrl: URL.createObjectURL(file),
        kind: 'image' as const,
      })),
    ]);
  };

  const handleVideoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    stopCamera();
    setMethod('video');
    setStatusMessage(null);

    const okType =
      ALLOWED_VIDEO_TYPES.includes(file.type.toLowerCase()) ||
      /\.(mp4|webm|mov)$/i.test(file.name);
    if (!okType) {
      setUploadError('Unsupported video format. Please upload an MP4, WebM, or MOV video.');
      return;
    }
    if (file.size > MAX_VIDEO_SIZE_BYTES) {
      setUploadError('Video exceeds the 100 MB upload limit. Please select a shorter clip.');
      return;
    }

    setUploadError(null);
    media.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setMedia([
      {
        id: makeId('media'),
        file,
        previewUrl: URL.createObjectURL(file),
        kind: 'video',
      },
    ]);
  };

  const farmFieldOptions = useMemo(() => {
    const options: Array<{ key: string; label: string; farmId: string; fieldId: string | null; cropType?: string; growthStage?: string }> = [];
    workspace.farms.forEach((farm: FarmRecord) => {
      if (farm.fields.length === 0) {
        options.push({
          key: `${farm.id}::`,
          label: farm.name,
          farmId: farm.id,
          fieldId: null,
        });
      } else {
        farm.fields.forEach((field) => {
          options.push({
            key: `${farm.id}::${field.id}`,
            label: `${farm.name} — ${field.name}${field.cropType ? ` (${field.cropType})` : ''}`,
            farmId: farm.id,
            fieldId: field.id,
            cropType: field.cropType,
            growthStage: field.growthStage,
          });
        });
      }
    });
    return options;
  }, [workspace.farms]);

  const handleFieldSelection = (value: string) => {
    setSelectedFieldKey(value);
    const found = farmFieldOptions.find((o) => o.key === value);
    if (found) {
      if (found.cropType && !cropType) setCropType(found.cropType);
      if (found.growthStage && !growthStage) setGrowthStage(found.growthStage);
    }
  };

  const totalMediaBytes = media.reduce((sum, item) => sum + item.file.size, 0);

  const handleAnalyzeClick = async () => {
    setUploadError(null);
    setStatusMessage(null);

    if (media.length === 0) {
      setUploadError(
        'Please select or capture at least one crop image or video before analyzing.'
      );
      return;
    }

    setSavingScan(true);
    try {
      const parsed = selectedFieldKey.split('::');
      const farmId = parsed[0] ? parsed[0] : null;
      const fieldId = parsed[1] ? parsed[1] : null;

      let previewDataUrl: string | null = null;
      const firstImage = media.find((item) => item.kind === 'image');
      if (firstImage) {
        previewDataUrl = await createThumbnailDataUrl(firstImage.file);
      }

      const newScan: ScanRecord = {
        id: makeId('scan'),
        method,
        fileNames: media.map((m) => m.file.name),
        totalSizeBytes: totalMediaBytes,
        mediaCount: media.length,
        cropType,
        growthStage,
        farmId,
        fieldId,
        note: note.trim(),
        status: previewMode ? 'sample_preview' : 'pending_backend',
        previewDataUrl,
        createdAt: new Date().toISOString(),
        isSample: previewMode,
      };

      let storagePaths: string[] = [];
      if (!previewMode && user && workspace.source === 'supabase' && supabase) {
        const uploadResult = await uploadCropMedia(
          user.id,
          newScan.id,
          media.map((m) => m.file)
        );
        storagePaths = uploadResult.paths;
      }

      const finalScan: ScanRecord = {
        ...newScan,
        storagePaths,
      };

      const nextScans = [finalScan, ...workspace.scans];
      const nextWorkspace = { ...workspace, scans: nextScans };
      setWorkspace(nextWorkspace);

      if (!previewMode && user) {
        if (workspace.source === 'supabase' && supabase) {
          const { error } = await supabase.from('scans').insert({
            id: finalScan.id,
            user_id: user.id,
            method: finalScan.method,
            file_names: finalScan.fileNames,
            storage_paths: storagePaths,
            total_size_bytes: finalScan.totalSizeBytes,
            media_count: finalScan.mediaCount,
            crop_type: finalScan.cropType || null,
            growth_stage: finalScan.growthStage || null,
            farm_id: finalScan.farmId,
            field_id: finalScan.fieldId,
            note: finalScan.note || null,
            status: 'pending_backend',
          });
          if (error) {
            writeLocalWorkspace(user.id, nextWorkspace);
          } else {
            // Create matching report shell linked by scan_id (never fabricates AI findings)
            await supabase.from('reports').insert({
              id: `report_${finalScan.id}`,
              user_id: user.id,
              scan_id: finalScan.id,
              farm_id: finalScan.farmId,
              field_id: finalScan.fieldId,
              status: 'pending_backend',
            });
            // Persist ALL farm/field associations (single or multi-farm) into scan_farm_links
            const allLinks: Array<{ farmId: string; fieldId: string | null }> = [];
            const seen = new Set<string>();
            const addKey = (k: string) => {
              if (!k) return;
              const [fm, fl] = k.split('::');
              if (!fm) return;
              const sig = `${fm}::${fl || ''}`;
              if (seen.has(sig)) return;
              seen.add(sig);
              allLinks.push({ farmId: fm, fieldId: fl || null });
            };
            addKey(selectedFieldKey);
            extraFieldKeys.forEach(addKey);
            if (allLinks.length > 0) {
              await saveScanFarmLinks(user.id, finalScan.id, allLinks);
            }
          }
        } else {
          writeLocalWorkspace(user.id, nextWorkspace);
        }
      }

      // Transfer the actual selected image/video files into AI Vision Analysis
      saveScanSession({
        scan: finalScan,
        media: cloneMediaAssets(media),
        previewMode,
      });

      navigate(
        previewMode
          ? `/analysis/${encodeURIComponent(finalScan.id)}?preview=1`
          : `/analysis/${encodeURIComponent(finalScan.id)}`
      );
    } finally {
      setSavingScan(false);
    }
  };

  const handleDeleteScan = async (scanId: string) => {
    const target = workspace.scans.find((s) => s.id === scanId);
    const nextScans = workspace.scans.filter((s) => s.id !== scanId);
    const nextWorkspace = { ...workspace, scans: nextScans };
    setWorkspace(nextWorkspace);
    if (!previewMode && user) {
      if (workspace.source === 'supabase' && supabase) {
        if (target?.storagePaths && target.storagePaths.length > 0) {
          await deleteCropMedia(target.storagePaths);
        }
        await supabase.from('scans').delete().eq('id', scanId).eq('user_id', user.id);
      } else {
        writeLocalWorkspace(user.id, nextWorkspace);
      }
    }
  };

  const getFarmFieldLabel = (farmId: string | null, fieldId: string | null) => {
    if (!farmId) return 'Unlinked';
    const farm = workspace.farms.find((f) => f.id === farmId);
    if (!farm) return 'Unlinked';
    if (!fieldId) return farm.name;
    const field = farm.fields.find((fl) => fl.id === fieldId);
    return field ? `${farm.name} • ${field.name}` : farm.name;
  };

  const handleNavSelect = (id: NavItemId) => {
    stopCamera();
    if (id === 'home') {
      navigate(previewMode ? '/preview' : '/home');
      return;
    }
    if (id === 'scan') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (id === 'farm') {
      navigate(previewMode ? '/my-farm?preview=1' : '/my-farm');
      return;
    }
    if (id === 'insights') {
      navigate(previewMode ? '/insights?preview=1' : '/insights');
      return;
    }
    if (id === 'profile') {
      navigate(previewMode ? '/profile?preview=1' : '/profile');
      return;
    }
    setModuleModal(t.navInsights);
  };

  const handleSignOut = async () => {
    setProfileModal(false);
    await signOut();
    navigate('/login', { replace: true });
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

      {/* Hidden File Inputs */}
      <input
        ref={singleInputRef}
        type="file"
        accept="image/*,.tif,.tiff"
        className="hidden"
        onChange={handleSingleImageChange}
      />
      <input
        ref={multiInputRef}
        type="file"
        accept="image/*,.tif,.tiff"
        multiple
        className="hidden"
        onChange={handleMultipleImagesChange}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={handleVideoChange}
      />

      {/* Top Header mirroring Scan reference */}
      <header className="sticky top-0 z-30 border-b border-[#E6EFEA] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-2 px-3.5 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => {
              stopCamera();
              navigate(previewMode ? '/preview' : '/home');
            }}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#DCE7E0] bg-white text-[#172B3A] shadow-2xs transition hover:bg-[#F2F7F4] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45]"
            aria-label="Back to Home"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={2.4} />
          </button>

          <img
            src={agriLogo}
            alt="AgriVision"
            className="h-8 w-auto max-w-[165px] object-contain sm:h-9 lg:hidden"
          />

          <div className="hidden lg:flex lg:items-center lg:gap-2">
            <span className="text-base font-semibold text-[#142B3B]">
              Scan Your Crop
            </span>
            {previewMode && (
              <span className="rounded-full bg-[#FFF3D1] px-2.5 py-0.5 text-[11px] font-semibold text-[#7A4B11] ring-1 ring-[#EAD08B]">
                Sample Preview
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#DCE7E0] bg-white text-[#172B3A] shadow-2xs transition hover:bg-[#F2F7F4] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45]"
            aria-label="Scanning help"
          >
            <HelpCircle className="h-4 w-4" strokeWidth={2.2} />
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-4 px-3.5 pb-28 pt-3.5 sm:space-y-5 sm:px-6 sm:pt-5 lg:px-8 lg:pb-12">
        {/* Preview or Local storage notice */}
        {previewMode ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7D4A3] bg-[#FFF8E6] px-3.5 py-2 text-xs text-[#6E4713]">
            <div className="flex items-center gap-2">
              <Info className="h-4 w-4 shrink-0 text-[#B47A1E]" />
              <span>
                Visual preview using clearly labelled sample data. Sign in to run live AI crop analysis and save reports.
              </span>
            </div>
            <Link to="/login" className="font-semibold text-[#176B45] hover:underline">
              Sign In
            </Link>
          </div>
        ) : workspace.notice ? (
          <div className="flex items-start gap-2 rounded-xl border border-[#DCE7E0] bg-white px-3.5 py-2.5 text-xs text-[#425763]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#176B45]" />
            <span>{workspace.notice}</span>
          </div>
        ) : null}

        {/* Hero Strip matching Scan reference (curved crop leaf banner) */}
        <section className="relative overflow-hidden rounded-[24px] border border-[#DCE8E0] bg-white shadow-2xs">
          <img
            src={cropHeroImg}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 h-full w-[68%] object-cover object-center opacity-95 sm:w-[58%]"
          />
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(95deg, #FFFFFF 0%, #FFFFFF 36%, rgba(255,255,255,0.82) 56%, rgba(255,255,255,0.08) 100%)',
            }}
          />
          {/* Subtle bottom green accent curve mirroring reference */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-gradient-to-r from-[#176B45]/20 via-[#3FA14B]/45 to-[#176B45]/30" />

          <div className="relative z-10 max-w-[66%] px-5 py-5 sm:max-w-[60%] sm:px-7 sm:py-6">
            <h1 className="text-[24px] font-extrabold leading-tight tracking-tight text-[#142B3B] sm:text-3xl">
              {locale === 'hi' ? 'अपनी फसल स्कैन करें' : locale === 'mr' ? 'तुमचे पीक स्कॅन करा' : 'Scan Your Crop'}
            </h1>
            <p className="mt-1.5 text-xs font-medium leading-relaxed text-[#384D59] sm:text-sm">
              {locale === 'hi'
                ? 'चुनें कि आप AgriVision से अपनी फसल की जांच कैसे करना चाहते हैं।'
                : locale === 'mr'
                ? 'AgriVision ने तुमचे पीक कसे तपासावे ते निवडा.'
                : 'Choose how you want AgriVision to examine your crop.'}
            </p>
          </div>
        </section>

        {/* 2x2 Grid of 4 Scanning Methods mirroring reference */}
        <section
          className="grid grid-cols-2 gap-2.5 max-[340px]:grid-cols-1 sm:gap-4 lg:grid-cols-4"
          aria-label="Scanning methods"
        >
          <ScanMethodCard
            active={method === 'single'}
            icon={<SingleImageIcon />}
            title={locale === 'hi' ? 'एक फ़ोटो' : locale === 'mr' ? 'एक फोटो' : 'Single Image'}
            description={
              locale === 'hi'
                ? 'फसल फ़ोटो, ड्रोन शॉट या सैटेलाइट छवि अपलोड करें।'
                : locale === 'mr'
                ? 'पीक फोटो, ड्रोन शॉट किंवा सॅटेलाइट प्रतिमा अपलोड करा.'
                : 'Upload a crop photo, drone shot or satellite image.'
            }
            buttonLabel={locale === 'hi' ? 'फ़ोटो चुनें' : locale === 'mr' ? 'फोटो निवडा' : 'Choose Image'}
            buttonIcon={<Camera className="h-4 w-4" />}
            onClick={() => singleInputRef.current?.click()}
          />
          <ScanMethodCard
            active={method === 'multiple'}
            icon={<MultipleImagesIcon />}
            title={locale === 'hi' ? 'कई फ़ोटो' : locale === 'mr' ? 'अनेक फोटो' : 'Multiple Images'}
            description={
              locale === 'hi'
                ? 'बेहतर जांच के लिए अपनी फसल के अलग-अलग कोण अपलोड करें।'
                : locale === 'mr'
                ? 'अधिक अचूक तपासणीसाठी पिकाचे वेगवेगळे फोटो अपलोड करा.'
                : 'Upload different views of your crop for a broader assessment.'
            }
            buttonLabel={locale === 'hi' ? 'फ़ोटो जोड़ें' : locale === 'mr' ? 'फोटो जोडा' : 'Add Images'}
            buttonIcon={<ImagePlus className="h-4 w-4" />}
            onClick={() => multiInputRef.current?.click()}
          />
          <ScanMethodCard
            active={method === 'live'}
            icon={<LiveScanIcon />}
            title={locale === 'hi' ? 'लाइव स्कैन' : locale === 'mr' ? 'लाइव्ह स्कॅन' : 'Live Scan'}
            description={
              locale === 'hi'
                ? 'अपना कैमरा फसल की ओर करें और सीधे जांच करें।'
                : locale === 'mr'
                ? 'कॅमेरा पिकाकडे धरा आणि थेट तपासणी करा.'
                : 'Point your camera at the crop and examine it.'
            }
            buttonLabel={
              cameraActive
                ? locale === 'hi' ? 'कैमरा चालू' : locale === 'mr' ? 'कॅमेरा सुरू' : 'Camera Active'
                : locale === 'hi' ? 'लाइव स्कैन शुरू करें' : locale === 'mr' ? 'लाइव्ह स्कॅन सुरू करा' : 'Start Live Scan'
            }
            buttonIcon={<Camera className="h-4 w-4" />}
            onClick={() => startCamera('environment')}
          />
          <ScanMethodCard
            active={method === 'video'}
            icon={<VideoAnalysisIcon />}
            title={locale === 'hi' ? 'वीडियो विश्लेषण' : locale === 'mr' ? 'व्हिडिओ विश्लेषण' : 'Video Analysis'}
            description={
              locale === 'hi'
                ? 'फ़्रेम-दर-फ़्रेम विश्लेषण के लिए फसल का वीडियो अपलोड करें।'
                : locale === 'mr'
                ? 'फ्रेम-बाय-फ्रेम विश्लेषणासाठी पिकाचा व्हिडिओ अपलोड करा.'
                : 'Upload a crop video for frame-by-frame AI analysis.'
            }
            buttonLabel={locale === 'hi' ? 'वीडियो अपलोड करें' : locale === 'mr' ? 'व्हिडिओ अपलोड करा' : 'Upload Video'}
            buttonIcon={<Video className="h-4 w-4" />}
            onClick={() => videoInputRef.current?.click()}
          />
        </section>

        {/* Camera / Upload Error Banners */}
        {uploadError && (
          <div
            className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs leading-relaxed text-red-800"
            role="alert"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span className="flex-1">{uploadError}</span>
            <button
              type="button"
              onClick={() => setUploadError(null)}
              aria-label="Dismiss error"
              className="text-red-500 hover:text-red-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {cameraError && (
          <div
            className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-900"
            role="alert"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span className="flex-1">{cameraError}</span>
            <button
              type="button"
              onClick={() => setCameraError(null)}
              aria-label="Dismiss camera message"
              className="text-amber-700 hover:text-amber-950"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {statusMessage && (
          <div
            className="flex items-center justify-between gap-2 rounded-xl border border-[#B8E1C9] bg-[#EDF8F1] px-4 py-2.5 text-xs font-medium text-[#145537]"
            role="status"
          >
            <span>{statusMessage}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="text-[#176B45]"
              aria-label="Dismiss"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Fullscreen Live Camera Scanning HUD */}
        {cameraActive && (
          <div
            ref={scannerRootRef}
            className="fixed inset-0 z-50 flex flex-col bg-black"
            role="dialog"
            aria-modal="true"
            aria-label="Live crop camera scanner"
          >
            {/* Top HUD bar */}
            <div className="relative z-20 flex items-center justify-between gap-2 bg-gradient-to-b from-black/85 to-transparent px-4 py-3.5 text-white">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-[#14B8A6] animate-pulse" />
                <span className="text-sm font-bold">{S.liveTitle}</span>
                {liveBusy && (
                  <span className="rounded-full bg-[#0D9488]/30 px-2 py-0.5 text-[10px] font-semibold text-[#99F6E4]">
                    Analyzing…
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {!previewMode && (
                  <button
                    type="button"
                    onClick={() => setLiveAutoScan((v) => !v)}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                      liveAutoScan
                        ? 'bg-[#0D9488] text-white'
                        : 'border border-white/35 bg-white/10 text-white'
                    }`}
                  >
                    {liveAutoScan ? S.autoOn : S.autoOff}
                  </button>
                )}
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
                  aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                >
                  {isFullscreen ? (
                    <Minimize2 className="h-4 w-4" />
                  ) : (
                    <Maximize2 className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
                  aria-label="Close live camera"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Fullscreen Video Feed + Accurately Aligned CV Overlay Layer */}
            <div ref={videoContainerRef} className="relative flex-1 overflow-hidden bg-black">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="h-full w-full object-contain"
              />

              {/* Aligned pixel-level SVG contour overlay strictly matching actual video pixels */}
              {videoBox && liveDetections.length > 0 && (
                <div
                  className="pointer-events-none absolute z-10 overflow-hidden"
                  style={{
                    left: `${videoBox.left}px`,
                    top: `${videoBox.top}px`,
                    width: `${videoBox.width}px`,
                    height: `${videoBox.height}px`,
                  }}
                  aria-hidden="true"
                >
                  <svg
                    className="h-full w-full"
                    viewBox="0 0 1000 1000"
                    preserveAspectRatio="none"
                  >
                    {liveDetections.map((det: { label?: string; kind?: string; bbox_norm: number[]; contour_norm?: number[][] }, idx) => {
                      const isHole = det.kind === 'leaf_hole';
                      const strokeColor = isHole ? '#EF4444' : det.kind === 'necrosis_or_lesion' ? '#B91C1C' : '#D97706';
                      const fillColor = isHole ? 'rgba(239,68,68,0.42)' : det.kind === 'necrosis_or_lesion' ? 'rgba(185,28,28,0.38)' : 'rgba(217,119,6,0.32)';
                      if (det.contour_norm && det.contour_norm.length >= 3) {
                        const pts = det.contour_norm
                          .map(([px, py]) => `${(px * 1000).toFixed(1)},${(py * 1000).toFixed(1)}`)
                          .join(' ');
                        return (
                          <polygon
                            key={`${det.label}_${idx}`}
                            points={pts}
                            fill={fillColor}
                            stroke={strokeColor}
                            strokeWidth="2"
                            vectorEffect="non-scaling-stroke"
                          />
                        );
                      }
                      return null;
                    })}
                  </svg>
                </div>
              )}

              {/* Animated Teal viewfinder brackets & truthful scan-line sweep */}
              <div
                className="pointer-events-none absolute inset-x-[12%] inset-y-[12%] sm:inset-x-[24%] sm:inset-y-[14%]"
                aria-hidden="true"
              >
                <span className="absolute left-0 top-0 h-10 w-10 rounded-tl-2xl border-l-4 border-t-4 border-[#14B8A6]" />
                <span className="absolute right-0 top-0 h-10 w-10 rounded-tr-2xl border-r-4 border-t-4 border-[#14B8A6]" />
                <span className="absolute bottom-0 left-0 h-10 w-10 rounded-bl-2xl border-b-4 border-l-4 border-[#14B8A6]" />
                <span className="absolute bottom-0 right-0 h-10 w-10 rounded-br-2xl border-b-4 border-r-4 border-[#14B8A6]" />
                <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl">
                  <div className="absolute inset-0 bg-[#00A8FF]/[0.06]" />
                  <div className="animate-cv-blue-scan absolute left-0 right-0 h-20">
                    <div className="h-full w-full bg-gradient-to-b from-transparent via-[#00D4FF]/25 to-[#00D4FF]/60" />
                    <div className="h-[2.5px] w-full bg-[#38BDF8] shadow-[0_0_16px_4px_rgba(0,212,255,0.85)]" />
                  </div>
                </div>
              </div>

              {/* Real-time AI Feedback Card (only shown when actual live frame returned data) */}
              {liveFeedback && (
                <div className="absolute inset-x-4 bottom-4 z-20 mx-auto max-w-md rounded-2xl border border-white/20 bg-black/75 p-3.5 text-white backdrop-blur-md">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-[#5EEAD4]">
                        {liveFeedback.crop}
                      </p>
                      <p className="truncate text-xs text-white/90">
                        {liveFeedback.condition}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-white/15 px-2.5 py-1 text-xs font-extrabold">
                      {liveFeedback.healthScore !== null ? `${liveFeedback.healthScore}/100` : 'Unconfirmed'}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11px] text-white/80">
                    Stress: <span className="capitalize">{liveFeedback.stressLevel}</span> ({liveFeedback.stressPct}%) • Boxes: {liveDetections.length}
                    {liveFeedback.confidence !== null ? ` • Conf: ${(liveFeedback.confidence * 100).toFixed(0)}%` : ''}
                  </p>
                  {liveFeedback.guidance.length > 0 && (
                    <p className="mt-1 text-[11px] text-[#99F6E4]">
                      {liveFeedback.guidance[0]}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Bottom Controls */}
            <div className="relative z-20 flex items-center justify-center gap-4 bg-[#0B1F16] px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4">
              <button
                type="button"
                onClick={() =>
                  startCamera(facingMode === 'environment' ? 'user' : 'environment')
                }
                className="flex h-12 w-12 items-center justify-center rounded-full border border-white/30 bg-white/10 text-white hover:bg-white/20"
                aria-label="Switch camera"
              >
                <SwitchCamera className="h-5 w-5" />
              </button>
              <button
                type="button"
                onClick={captureFrameFromCamera}
                className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-[#78E265] bg-white text-[#176B45] shadow-lg transition active:scale-95"
                aria-label="Capture photo"
              >
                <Camera className="h-7 w-7" strokeWidth={2.4} />
              </button>
              <button
                type="button"
                onClick={stopCamera}
                className="flex h-12 w-12 items-center justify-center rounded-full border border-white/25 bg-white/10 text-white/90 hover:bg-white/20"
                aria-label="Stop camera"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
        )}

        {/* Selected Media Preview Card mirroring reference */}
        <section
          className="rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-2xs"
          aria-label="Selected media preview"
        >
          {media.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#C7DBD0] bg-[#F6FAF7] px-4 py-6 text-center">
              <Camera className="h-7 w-7 text-[#5A856D]" aria-hidden="true" />
              <p className="mt-2 text-sm font-semibold text-[#172B3A]">
                {locale === 'hi' ? 'अभी कोई फ़ोटो या वीडियो नहीं चुना गया' : locale === 'mr' ? 'अद्याप कोणताही फोटो किंवा व्हिडिओ निवडलेला नाही' : 'No crop image or video selected yet'}
              </p>
              <p className="mt-1 max-w-md text-xs text-[#5D727D]">
                {locale === 'hi'
                  ? 'फ़ोटो देखने के लिए ऊपर से एक फ़ोटो, कई फ़ोटो, लाइव स्कैन या वीडियो विश्लेषण चुनें।'
                  : locale === 'mr'
                  ? 'फोटो पाहण्यासाठी वरून एक फोटो, अनेक फोटो, लाइव्ह स्कॅन किंवा व्हिडिओ विश्लेषण निवडा.'
                  : 'Choose Single Image, Multiple Images, Live Scan, or Video Analysis above to preview your crop media.'}
              </p>
            </div>
          ) : media.length === 1 && media[0].kind === 'video' ? (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#142B3B]">
                    {locale === 'hi' ? 'चयनित वीडियो' : locale === 'mr' ? 'निवडलेला व्हिडिओ' : 'Selected Video'}
                  </p>
                  <p className="truncate text-xs text-[#5B707A]">
                    {media[0].file.name}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removeMediaItem(media[0].id)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F2F7F4] text-[#425763] hover:bg-red-50 hover:text-red-700"
                  aria-label="Remove video"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <video
                src={media[0].previewUrl}
                controls
                playsInline
                className="max-h-72 w-full rounded-xl bg-black object-contain"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => videoInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#CADBD1] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#172B3A] hover:border-[#176B45] hover:text-[#176B45]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {locale === 'hi' ? 'वीडियो बदलें' : locale === 'mr' ? 'व्हिडिओ बदला' : 'Replace Video'}
                </button>
                <button
                  type="button"
                  onClick={clearMedia}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#E5D4D4] bg-white px-3.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {locale === 'hi' ? 'हटाएँ' : locale === 'mr' ? 'काढा' : 'Remove'}
                </button>
              </div>
            </div>
          ) : media.length === 1 ? (
            <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center">
              <div className="relative h-28 w-full shrink-0 overflow-hidden rounded-xl ring-1 ring-[#DCE7E0] sm:h-24 sm:w-36">
                <img
                  src={media[0].previewUrl}
                  alt={media[0].file.name}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => removeMediaItem(media[0].id)}
                  className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-white/95 text-[#142B3B] shadow-sm transition hover:bg-red-50 hover:text-red-700"
                  aria-label="Remove image"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-[#142B3B]">
                  {locale === 'hi' ? 'चयनित फ़ोटो' : locale === 'mr' ? 'निवडलेला फोटो' : 'Selected Image'}
                </p>
                <p className="mt-0.5 truncate text-xs text-[#5B707A]">
                  {media[0].file.name}
                </p>

                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      method === 'live'
                        ? startCamera(facingMode)
                        : singleInputRef.current?.click()
                    }
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#CADBD1] bg-white px-4 py-1.5 text-xs font-semibold text-[#172B3A] transition hover:border-[#176B45] hover:text-[#176B45]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {locale === 'hi' ? 'दोबारा लें' : locale === 'mr' ? 'पुन्हा घ्या' : 'Retake'}
                  </button>
                  <button
                    type="button"
                    onClick={() => multiInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#CADBD1] bg-white px-4 py-1.5 text-xs font-semibold text-[#172B3A] transition hover:border-[#176B45] hover:text-[#176B45]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add More
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-[#142B3B]">
                    Selected Images ({media.length}/{MAX_MULTI_IMAGES})
                  </p>
                  <p className="text-xs text-[#5B707A]">
                    Total size: {formatFileSize(totalMediaBytes)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {media.length < MAX_MULTI_IMAGES && (
                    <button
                      type="button"
                      onClick={() => multiInputRef.current?.click()}
                      className="inline-flex items-center gap-1 rounded-full border border-[#CADBD1] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#172B3A] hover:border-[#176B45] hover:text-[#176B45]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add More
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={clearMedia}
                    className="inline-flex items-center gap-1 rounded-full border border-[#E5D4D4] bg-white px-3.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear All
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5">
                {media.map((item) => (
                  <div key={item.id} className="group relative">
                    <div className="aspect-square overflow-hidden rounded-xl ring-1 ring-[#DCE7E0]">
                      <img
                        src={item.previewUrl}
                        alt={item.file.name}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => removeMediaItem(item.id)}
                      className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-white/95 text-[#142B3B] shadow-sm hover:bg-red-50 hover:text-red-700"
                      aria-label={`Remove ${item.file.name}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                    <p className="mt-1 truncate text-[10px] text-[#5B707A]">
                      {item.file.name}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Collapsible Crop Details (Optional) matching reference */}
        <section className="rounded-2xl border border-[#DCE7E0] bg-white shadow-2xs">
          <button
            type="button"
            onClick={() => setDetailsOpen((o) => !o)}
            className="flex w-full items-center justify-between gap-2 px-4 py-3.5 text-left sm:px-5"
            aria-expanded={detailsOpen}
          >
            <span className="inline-flex items-center gap-2 text-sm font-bold text-[#142B3B] sm:text-base">
              <Leaf className="h-5 w-5 text-[#176B45]" aria-hidden="true" />
              {S.cropDetailsOptional}
            </span>
            {detailsOpen ? (
              <ChevronUp className="h-4 w-4 text-[#4C626D]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#4C626D]" />
            )}
          </button>

          {detailsOpen && (
            <div className="grid gap-3 border-t border-[#EBF2EE] px-4 pb-4 pt-3.5 sm:grid-cols-2 sm:gap-4 sm:px-5 sm:pb-5">
              <div>
                <label
                  htmlFor="scan-crop-type"
                  className="mb-1 block text-xs font-semibold text-[#384D59]"
                >
                  {S.cropType}
                </label>
                <select
                  id="scan-crop-type"
                  value={cropType}
                  onChange={(e) => setCropType(e.target.value)}
                  className="w-full rounded-xl border border-[#D4E2DA] bg-[#FAFCFB] px-3 py-2.5 text-sm text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#176B45]/20"
                >
                  <option value="">{locale === 'hi' ? 'फसल चुनें (वैकल्पिक)' : locale === 'mr' ? 'पीक निवडा (ऐच्छिक)' : 'Select crop (optional)'}</option>
                  {CROP_TYPES.map((crop) => (
                    <option key={crop} value={crop}>
                      {translateCrop(crop, locale)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="scan-farm-field"
                  className="mb-1 block text-xs font-semibold text-[#384D59]"
                >
                  {S.farmField}
                </label>
                <div className="relative">
                  <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#176B45]" />
                  <select
                    id="scan-farm-field"
                    value={selectedFieldKey}
                    onChange={(e) => handleFieldSelection(e.target.value)}
                    className="w-full rounded-xl border border-[#D4E2DA] bg-[#FAFCFB] py-2.5 pl-9 pr-3 text-sm text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#176B45]/20"
                  >
                    <option value="">
                      {farmFieldOptions.length === 0
                        ? locale === 'hi' ? 'अभी कोई खेत नहीं जोड़ा गया (वैकल्पिक)' : locale === 'mr' ? 'अद्याप कोणतेही शेत जोडलेले नाही (ऐच्छिक)' : 'No farms added yet (optional)'
                        : locale === 'hi' ? 'खेत / भूखंड चुनें (वैकल्पिक)' : locale === 'mr' ? 'शेत / प्लॉट निवडा (ऐच्छिक)' : 'Select farm / field (optional)'}
                    </option>
                    {farmFieldOptions.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {farmFieldOptions.length > 1 && (
                <div className="sm:col-span-2">
                  <p className="mb-1.5 text-xs font-semibold text-[#384D59]">
                    {S.linkAdditional}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {farmFieldOptions
                      .filter((opt) => opt.key !== selectedFieldKey)
                      .map((opt) => {
                        const checked = extraFieldKeys.includes(opt.key);
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() =>
                              setExtraFieldKeys((prev) =>
                                prev.includes(opt.key)
                                  ? prev.filter((k) => k !== opt.key)
                                  : [...prev, opt.key]
                              )
                            }
                            className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 transition ${
                              checked
                                ? 'bg-[#176B45] text-white ring-[#176B45]'
                                : 'bg-white text-[#384D59] ring-[#D4E2DA] hover:border-[#176B45]'
                            }`}
                          >
                            {checked ? '✓ ' : '+ '}
                            {opt.label}
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="scan-growth-stage"
                  className="mb-1 block text-xs font-semibold text-[#384D59]"
                >
                  {S.growthStage}
                </label>
                <select
                  id="scan-growth-stage"
                  value={growthStage}
                  onChange={(e) => setGrowthStage(e.target.value)}
                  className="w-full rounded-xl border border-[#D4E2DA] bg-[#FAFCFB] px-3 py-2.5 text-sm text-[#142B3B] focus:border-[#176B45] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#176B45]/20"
                >
                  <option value="">{locale === 'hi' ? 'विकास चरण चुनें (वैकल्पिक)' : locale === 'mr' ? 'वाढीचा टप्पा निवडा (ऐच्छिक)' : 'Select growth stage (optional)'}</option>
                  {GROWTH_STAGES.map((stage) => (
                    <option key={stage} value={stage}>
                      {translateGrowthStage(stage, locale)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="scan-note"
                  className="mb-1 block text-xs font-semibold text-[#384D59]"
                >
                  {S.observationNote}
                </label>
                <div className="relative">
                  <StickyNote className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6C808A]" />
                  <input
                    id="scan-note"
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={S.notePlaceholder}
                    maxLength={240}
                    className="w-full rounded-xl border border-[#D4E2DA] bg-[#FAFCFB] py-2.5 pl-9 pr-3 text-sm text-[#142B3B] placeholder-[#8A9BA5] focus:border-[#176B45] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#176B45]/20"
                  />
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Prominent Full-Width CTA mirroring reference */}
        <button
          type="button"
          onClick={handleAnalyzeClick}
          disabled={savingScan}
          className="flex w-full items-center justify-center gap-2.5 rounded-full bg-[#176B45] px-6 py-3.5 text-base font-bold text-white shadow-[0_8px_20px_rgba(23,107,69,0.28)] transition hover:bg-[#125637] active:scale-[0.99] disabled:opacity-75 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45] focus-visible:ring-offset-2"
        >
          <BarChart2 className="h-5 w-5" strokeWidth={2.4} aria-hidden="true" />
          <span>{savingScan ? S.savingRecord : S.analyzeCta}</span>
          <ChevronRight className="h-5 w-5" strokeWidth={2.6} aria-hidden="true" />
        </button>

        {/* Collapsible Tips for a Better Scan strip matching reference */}
        <section className="rounded-2xl border border-[#CDE6D6] bg-[#EBF6EE] px-4 py-3 shadow-2xs sm:px-5">
          <button
            type="button"
            onClick={() => setTipsOpen((o) => !o)}
            className="flex w-full items-center justify-between gap-2 text-left"
            aria-expanded={tipsOpen}
          >
            <span className="inline-flex items-center gap-2 text-sm font-bold text-[#144B32]">
              <Lightbulb className="h-5 w-5 text-[#E5A00D]" aria-hidden="true" />
              {S.tipsTitle}
            </span>
            {tipsOpen ? (
              <ChevronUp className="h-4 w-4 text-[#1E5B3E]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#1E5B3E]" />
            )}
          </button>

          {tipsOpen && (
            <div className="mt-3 grid gap-3 border-t border-[#CBE4D4] pt-3 sm:grid-cols-3 sm:divide-x sm:divide-[#CBE4D4]">
              <TipItem
                icon={<Camera className="h-4 w-4 text-[#176B45]" />}
                text={S.tip1}
              />
              <TipItem
                icon={<Focus className="h-4 w-4 text-[#176B45]" />}
                text={S.tip2}
                padded
              />
              <TipItem
                icon={<Sun className="h-4 w-4 text-[#176B45]" />}
                text={S.tip3}
                padded
              />
            </div>
          )}
        </section>

        {/* Recent Scans section */}
        <section className="rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-2xs sm:p-5">
          <div className="flex items-center justify-between gap-2 pb-3">
            <div className="flex items-center gap-2">
              <Clock className="h-5 w-5 text-[#142B3B]" />
              <h2 className="text-base font-bold text-[#142B3B]">{S.recentScans}</h2>
              {previewMode && (
                <span className="rounded-full bg-[#FFF3D1] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#7A4B11]">
                  Sample
                </span>
              )}
            </div>
            <span className="text-xs font-medium text-[#60747E]">
              {workspace.scans.length} {S.saved}
            </span>
          </div>

          {dataLoading ? (
            <p className="py-4 text-center text-xs text-[#60747E]">Loading scans…</p>
          ) : workspace.scans.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D3E2D9] bg-[#F7FBF8] px-4 py-6 text-center">
              <p className="text-sm font-semibold text-[#172B3A]">
                {S.noScansTitle}
              </p>
              <p className="mx-auto mt-1 max-w-sm text-xs text-[#5D727D]">
                {S.noScansBody}
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#EEF3F0]">
              {workspace.scans.map((scan) => {
                const linkedReport = (workspace.reports ?? []).find((r) => r.scanId === scan.id);
                const resolvedStatus =
                  scan.status === 'sample_preview'
                    ? 'sample_preview'
                    : linkedReport?.status === 'completed' || scan.status === 'completed'
                    ? 'completed'
                    : linkedReport?.status === 'failed' || scan.status === 'failed'
                    ? 'failed'
                    : 'pending_backend';
                const statusBadgeClass =
                  resolvedStatus === 'sample_preview'
                    ? 'bg-[#FFF3D1] text-[#7A4B11]'
                    : resolvedStatus === 'completed'
                    ? 'bg-[#E6F5EC] text-[#176B45]'
                    : resolvedStatus === 'failed'
                    ? 'bg-red-50 text-red-700'
                    : 'bg-[#E9F1FA] text-[#28517A]';
                const statusBadgeLabel =
                  resolvedStatus === 'sample_preview'
                    ? 'Sample'
                    : resolvedStatus === 'completed'
                    ? 'Completed'
                    : resolvedStatus === 'failed'
                    ? 'Failed'
                    : 'Pending';
                const openScan = () =>
                  navigate(
                    `/analysis?scanId=${encodeURIComponent(scan.id)}${previewMode ? '&preview=1' : ''}`
                  );
                return (
                <li
                  key={scan.id}
                  onClick={openScan}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openScan();
                    }
                  }}
                  className="flex cursor-pointer items-center gap-3 rounded-lg px-1 py-3 transition hover:bg-[#F5FAF7]"
                >
                  {scan.previewDataUrl ? (
                    <img
                      src={scan.previewDataUrl}
                      alt=""
                      className="h-12 w-16 shrink-0 rounded-lg object-cover ring-1 ring-[#DCE7E0]"
                    />
                  ) : (
                    <div className="flex h-12 w-16 shrink-0 items-center justify-center rounded-lg bg-[#EDF6F0] text-[#176B45] ring-1 ring-[#DCE7E0]">
                      {scan.method === 'video' ? (
                        <Video className="h-5 w-5" />
                      ) : (
                        <Camera className="h-5 w-5" />
                      )}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="truncate text-sm font-semibold text-[#142B3B]">
                        {METHOD_LABELS[scan.method]} ({scan.mediaCount})
                      </p>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass}`}>
                        {statusBadgeLabel}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-xs text-[#5B707A]">
                      {scan.cropType ? `${scan.cropType} • ` : ''}
                      {getFarmFieldLabel(scan.farmId, scan.fieldId)}
                    </p>
                    <p className="text-[11px] text-[#738690]">
                      {formatRelativeDate(scan.createdAt)} •{' '}
                      {formatFileSize(scan.totalSizeBytes)}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteScan(scan.id);
                    }}
                    className="rounded-full p-2 text-[#6C808A] transition hover:bg-red-50 hover:text-red-700"
                    aria-label="Delete scan record"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>

      {/* Honest AI Not Configured Modal */}
      {analysisModal === 'not_configured' && (
        <Modal
          title="Scan Saved"
          onClose={() => setAnalysisModal(null)}
          closeLabel="Got It"
        >
          <div className="flex items-start gap-3 rounded-xl border border-[#CBE4D4] bg-[#EDF8F1] p-3.5 text-xs leading-relaxed text-[#145537]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#176B45]" />
            <p>
              {previewMode
                ? 'In Preview Mode, sample scans are added temporarily so you can explore the interface. Sign in to run real AI analysis.'
                : 'Your scan record has been saved. Click Analyze My Crop to open the AI Vision Analysis workspace.'}
            </p>
          </div>
        </Modal>
      )}

      {/* Help Modal */}
      {helpOpen && (
        <Modal
          title="How to Scan Your Crop"
          onClose={() => setHelpOpen(false)}
          closeLabel="Close"
        >
          <ul className="space-y-2.5 text-sm text-[#384D59]">
            <li>
              <strong className="text-[#142B3B]">Single Image:</strong> Best for one clear close-up leaf or plant issue (JPG, PNG, WebP, HEIC up to 15 MB).
            </li>
            <li>
              <strong className="text-[#142B3B]">Multiple Images:</strong> Upload up to {MAX_MULTI_IMAGES} angles of the same crop or field.
            </li>
            <li>
              <strong className="text-[#142B3B]">Live Scan:</strong> Grants real camera access on your device so you can frame and capture right away.
            </li>
            <li>
              <strong className="text-[#142B3B]">Video Analysis:</strong> Upload a short MP4, WebM, or MOV clip (up to 100 MB) and preview it before submitting.
            </li>
          </ul>
        </Modal>
      )}

      {/* Profile Modal */}
      {profileModal && (
        <Modal
          title={t.accountDetails}
          onClose={() => setProfileModal(false)}
          closeLabel={t.close}
          hideFooterButton
        >
          <p className="text-sm font-bold text-[#142B3B]">
            {previewMode ? 'Farmer (Preview)' : displayName}
          </p>
          <p className="mt-0.5 text-xs text-[#5D727D]">
            {previewMode
              ? t.previewAccountLabel
              : user?.email || user?.phone || t.signedInAs}
          </p>
          <div className="mt-4 flex flex-col gap-2">
            {previewMode ? (
              <Link
                to="/login"
                className="rounded-xl bg-[#176B45] px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-[#125637]"
              >
                {t.goToSignIn}
              </Link>
            ) : (
              <button
                type="button"
                onClick={handleSignOut}
                className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-100"
              >
                {t.signOut}
              </button>
            )}
            <button
              type="button"
              onClick={() => setProfileModal(false)}
              className="rounded-xl border border-[#DCE7E0] px-4 py-2 text-sm font-semibold text-[#172B3A] hover:bg-[#F2F7F4]"
            >
              {t.close}
            </button>
          </div>
        </Modal>
      )}

      {/* Unbuilt Module Notice (Insights only) */}
      {moduleModal && (
        <Modal
          title={moduleModal}
          onClose={() => setModuleModal(null)}
          closeLabel={t.close}
        >
          <p className="text-sm leading-relaxed text-[#425763]">
            Use the main navigation bar to open Home, Scan, My Farm, Insights, Reports, or Profile.
          </p>
        </Modal>
      )}
    </div>
  );
}

function ScanMethodCard({
  active,
  icon,
  title,
  description,
  buttonLabel,
  buttonIcon,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  title: string;
  description: string;
  buttonLabel: string;
  buttonIcon: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <div
      className={`flex h-full flex-col items-center rounded-2xl border bg-white p-3 text-center shadow-[0_3px_14px_rgba(20,56,38,0.05)] transition sm:p-4 ${
        active
          ? 'border-[#176B45] ring-2 ring-[#176B45]/15'
          : 'border-[#DCE7E0] hover:border-[#9FC4AE]'
      }`}
    >
      <div className="flex h-12 items-center justify-center sm:h-14">{icon}</div>
      <h2 className="mt-2 text-[13px] font-bold text-[#142B3B] sm:text-base">{title}</h2>
      <p className="mt-1 flex-1 text-[11px] leading-snug text-[#4F6470] sm:text-xs">
        {description}
      </p>
      <button
        type="button"
        onClick={onClick}
        className="mt-3 inline-flex w-full items-center justify-center gap-1 rounded-full bg-[#176B45] px-2 py-2 text-[10.5px] font-semibold text-white shadow-xs transition hover:bg-[#125637] active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45] sm:gap-1.5 sm:px-3 sm:text-xs"
      >
        {buttonIcon}
        <span className="truncate">{buttonLabel}</span>
      </button>
    </div>
  );
}

function TipItem({
  icon,
  text,
  padded,
}: {
  icon: React.ReactNode;
  text: string;
  padded?: boolean;
}) {
  return (
    <div className={`flex items-center gap-2 ${padded ? 'sm:pl-3' : ''}`}>
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/90 shadow-2xs">
        {icon}
      </span>
      <span className="text-[11px] font-medium leading-snug text-[#1E4432] sm:text-xs">
        {text}
      </span>
    </div>
  );
}

/* Crisp custom icons closely mirroring the Scan Your Crop reference */
function SingleImageIcon() {
  return (
    <svg viewBox="0 0 64 48" className="h-11 w-14" aria-hidden="true">
      <rect x="6" y="12" width="38" height="28" rx="6" fill="#0F2A3A" />
      <path d="M16 12 L19 6 H31 L34 12 Z" fill="#0F2A3A" />
      <circle cx="25" cy="26" r="8" fill="#FFFFFF" />
      <circle cx="25" cy="26" r="4.5" fill="#0F2A3A" />
      <rect x="28" y="21" width="28" height="21" rx="3" fill="#FFFFFF" stroke="#176B45" strokeWidth="2.5" />
      <path d="M31 38 L39 29 L45 35 L49 31 L53 38 Z" fill="#3FA14B" />
      <circle cx="48" cy="26" r="2.2" fill="#176B45" />
    </svg>
  );
}

function MultipleImagesIcon() {
  return (
    <svg viewBox="0 0 68 48" className="h-11 w-16" aria-hidden="true">
      <g transform="rotate(-10 26 24)">
        <rect x="8" y="10" width="32" height="24" rx="3" fill="#EBF6EE" stroke="#176B45" strokeWidth="2" />
      </g>
      <g transform="rotate(8 40 24)">
        <rect x="26" y="10" width="32" height="24" rx="3" fill="#EBF6EE" stroke="#176B45" strokeWidth="2" />
      </g>
      <rect x="17" y="13" width="34" height="26" rx="3" fill="#FFFFFF" stroke="#0F2A3A" strokeWidth="2.2" />
      <path d="M20 35 L29 25 L36 32 L41 27 L48 35 Z" fill="#3FA14B" />
      <circle cx="42" cy="20" r="2.5" fill="#176B45" />
    </svg>
  );
}

function LiveScanIcon() {
  return (
    <svg viewBox="0 0 64 48" className="h-11 w-14" aria-hidden="true">
      <path d="M12 16 V9 Q12 6 15 6 H22" fill="none" stroke="#176B45" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M52 16 V9 Q52 6 49 6 H42" fill="none" stroke="#176B45" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M12 32 V39 Q12 42 15 42 H22" fill="none" stroke="#176B45" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M52 32 V39 Q52 42 49 42 H42" fill="none" stroke="#176B45" strokeWidth="2.8" strokeLinecap="round" />
      <rect x="17" y="15" width="30" height="21" rx="4.5" fill="#0F2A3A" />
      <path d="M24 15 L26.5 11 H37.5 L40 15 Z" fill="#0F2A3A" />
      <circle cx="32" cy="25.5" r="6" fill="#FFFFFF" />
      <circle cx="32" cy="25.5" r="3.4" fill="#176B45" />
    </svg>
  );
}

function VideoAnalysisIcon() {
  return (
    <svg viewBox="0 0 64 48" className="h-11 w-14" aria-hidden="true">
      <rect x="8" y="11" width="36" height="26" rx="5" fill="#0F2A3A" />
      <path d="M44 19 L56 13 V35 L44 29 Z" fill="#176B45" />
      <path d="M22 18 L34 24 L22 30 Z" fill="#FFFFFF" />
    </svg>
  );
}
