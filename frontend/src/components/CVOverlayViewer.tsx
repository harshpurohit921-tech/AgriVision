import { useEffect, useMemo, useRef, useState } from 'react';
import { ZoomIn, ZoomOut, RotateCcw, Info, ShieldCheck, Maximize2, Minimize2 } from 'lucide-react';
import { useAuth } from '../lib/auth';

export interface CVDetection {
  label: string;
  kind: string;
  severity?: string;
  source?: string;
  bbox_norm: number[];
  contour_norm?: number[][];
  area_percent: number;
}

interface CVOverlayViewerProps {
  imageSrc: string;
  alt: string;
  detections?: CVDetection[];
  referenceContours?: number[][][];
  showDetections?: boolean;
  showContours?: boolean;
  isProcessing?: boolean;
  cropConfirmed?: boolean;
  detectionMessage?: string;
  showZoomControls?: boolean;
  maxHeightClass?: string;
}

interface FindingStyle {
  stroke: string;
  fill: string;
  badgeBg: string;
  chipClass: string;
  label: string;
  dashed?: boolean;
  useHatch?: boolean;
}

const FINDING_STYLES: Record<string, FindingStyle> = {
  leaf_hole: {
    stroke: '#EF4444',
    fill: 'rgba(239, 68, 68, 0.14)',
    badgeBg: 'bg-[#EF4444]/95',
    chipClass: 'bg-[#FEF2F2] text-[#B91C1C] ring-[#FECACA]',
    label: 'Hole Damage',
  },
  possible_insect_damage: {
    stroke: '#F97316',
    fill: 'url(#cv-insect-hatch)',
    badgeBg: 'bg-[#F97316]/95',
    chipClass: 'bg-[#FFF7ED] text-[#C2410C] ring-[#FED7AA]',
    label: 'Possible Insect Damage',
    useHatch: true,
  },
  necrosis_or_lesion: {
    stroke: '#B91C1C',
    fill: 'rgba(185, 28, 28, 0.18)',
    badgeBg: 'bg-[#B91C1C]/95',
    chipClass: 'bg-[#FEF2F2] text-[#991B1B] ring-[#FCA5A5]',
    label: 'Necrotic Lesion',
  },
  chlorosis_yellowing: {
    stroke: '#EAB308',
    fill: 'rgba(234, 179, 8, 0.18)',
    badgeBg: 'bg-[#CA8A04]/95',
    chipClass: 'bg-[#FEFCE8] text-[#A16207] ring-[#FDE047]',
    label: 'Yellowing',
  },
  physical_damage: {
    stroke: '#A855F7',
    fill: 'rgba(168, 85, 247, 0.14)',
    badgeBg: 'bg-[#9333EA]/95',
    chipClass: 'bg-[#FAF5FF] text-[#7E22CE] ring-[#E9D5FF]',
    label: 'Physical Damage',
  },
  possible_damage: {
    stroke: '#D97706',
    fill: 'rgba(217, 119, 6, 0.14)',
    badgeBg: 'bg-[#D97706]/95',
    chipClass: 'bg-[#FFFBEB] text-[#B45309] ring-[#FDE68A]',
    label: 'Possible Damage',
  },
};

const DEFAULT_STYLE = FINDING_STYLES.possible_damage;
const HEALTHY_COLOR = '#0D9488';

/**
 * Premium zoom-safe, fullscreen-capable Computer Vision overlay viewer.
 * - Electric-blue/cyan scanning beam while real backend processing runs.
 * - Distinct stroke/fill/pattern styles per finding type.
 * - Smart label de-overlapping so finding badges stay legible.
 * - Progressive reveal driven strictly by actual returned detections.
 */
const LABEL_I18N: Record<'en' | 'hi' | 'mr', Record<string, string>> = {
  en: {
    healthy: 'Healthy Tissue',
    leaf_hole: 'Hole Damage',
    possible_insect_damage: 'Possible Insect Damage',
    necrosis_or_lesion: 'Necrotic Lesion',
    chlorosis_yellowing: 'Yellowing',
    physical_damage: 'Physical Damage',
    possible_damage: 'Possible Damage',
    scanning: 'Scanning Leaf Regions…',
    cvBadge: 'Pixel-Level CV Analysis',
    original: 'Original Photograph',
    exitFs: 'Exit Fullscreen',
    noDmg: 'No damaged regions detected',
  },
  hi: {
    healthy: 'स्वस्थ भाग',
    leaf_hole: 'छेद की क्षति',
    possible_insect_damage: 'संभावित कीट क्षति',
    necrosis_or_lesion: 'धब्बे / गलन',
    chlorosis_yellowing: 'पीलापन',
    physical_damage: 'भौतिक क्षति',
    possible_damage: 'संभावित क्षति',
    scanning: 'पत्ती की जांच हो रही है…',
    cvBadge: 'पिक्सेल-स्तरीय CV विश्लेषण',
    original: 'मूल फ़ोटो',
    exitFs: 'फुलस्क्रीन बंद करें',
    noDmg: 'कोई क्षतिग्रस्त भाग नहीं मिला',
  },
  mr: {
    healthy: 'निरोगी भाग',
    leaf_hole: 'छिद्राचे नुकसान',
    possible_insect_damage: 'संभाव्य कीड नुकसान',
    necrosis_or_lesion: 'डाग / कुजणे',
    chlorosis_yellowing: 'पिवळसरपणा',
    physical_damage: 'भौतिक नुकसान',
    possible_damage: 'संभाव्य नुकसान',
    scanning: 'पानाची तपासणी सुरू आहे…',
    cvBadge: 'पिक्सेल-स्तरीय CV विश्लेषण',
    original: 'मूळ फोटो',
    exitFs: 'फुलस्क्रीन बंद करा',
    noDmg: 'कोणताही नुकसान झालेला भाग आढळला नाही',
  },
};

export function CVOverlayViewer({
  imageSrc,
  alt,
  detections = [],
  referenceContours = [],
  showDetections = true,
  showContours = true,
  isProcessing = false,
  cropConfirmed = true,
  detectionMessage,
  showZoomControls = true,
  maxHeightClass = 'max-h-[480px]',
}: CVOverlayViewerProps) {
  const { locale } = useAuth();
  const L = LABEL_I18N[locale === 'hi' || locale === 'mr' ? locale : 'en'];
  const [zoom, setZoom] = useState(1);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [revealedCount, setRevealedCount] = useState(0);
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showDetections || !cropConfirmed || detections.length === 0) {
      setRevealedCount(0);
      return;
    }
    setRevealedCount(0);
    let idx = 0;
    const timer = window.setInterval(() => {
      idx += 1;
      setRevealedCount(idx);
      if (idx >= detections.length) {
        window.clearInterval(timer);
      }
    }, 85);
    return () => window.clearInterval(timer);
  }, [imageSrc, showDetections, cropConfirmed, detections.length]);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && stageRef.current?.requestFullscreen) {
        await stageRef.current.requestFullscreen();
        setIsFullscreen(true);
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
        setIsFullscreen(false);
      } else {
        setIsFullscreen((v) => !v);
      }
    } catch {
      setIsFullscreen((v) => !v);
    }
  };

  // Non-overlapping HTML label positions (top-down greedy placement)
  const visibleLabels = useMemo(() => {
    const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const out: Array<{ idx: number; topPct: number; leftPct: number }> = [];
    const limit = Math.min(revealedCount, detections.length);
    for (let i = 0; i < limit; i += 1) {
      const [bx, by] = detections[i].bbox_norm;
      const topPct = Math.max(1, by * 100 - 4.2);
      const leftPct = Math.min(78, Math.max(1, bx * 100));
      const box = { x1: leftPct, y1: topPct, x2: leftPct + 20, y2: topPct + 6.5 };
      const collides = placed.some(
        (p) => !(box.x2 < p.x1 || box.x1 > p.x2 || box.y2 < p.y1 || box.y1 > p.y2)
      );
      if (!collides || activeIdx === i) {
        out.push({ idx: i, topPct, leftPct });
        placed.push(box);
      }
    }
    return out;
  }, [detections, revealedCount, activeIdx]);

  const presentKinds = useMemo(() => {
    const set = new Set<string>();
    detections.forEach((d) => set.add(d.kind));
    return Array.from(set);
  }, [detections]);

  const hasReliableEvidence = cropConfirmed && showDetections && detections.length > 0;
  const hasRefContours = cropConfirmed && showContours && referenceContours.length > 0;

  return (
    <div className="space-y-2.5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          {isProcessing ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EFF9FF] px-2.5 py-0.5 font-semibold text-[#0284C7] ring-1 ring-[#7DD3FC]">
              <span className="h-2 w-2 rounded-full bg-[#00B8FF] animate-pulse" />
              {L.scanning}
            </span>
          ) : showDetections || showContours ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#F0FDFA] px-2.5 py-0.5 font-semibold text-[#0F766E] ring-1 ring-[#99F6E4]">
              <ShieldCheck className="h-3 w-3" />
              {L.cvBadge}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#F4F7F5] px-2.5 py-0.5 font-semibold text-[#425763] ring-1 ring-[#DCE7E0]">
              <Info className="h-3 w-3" />
              {L.original}
            </span>
          )}
        </div>

        {showZoomControls && (
          <div className="flex items-center gap-1 rounded-lg bg-[#EEF5F0] p-0.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
              className="rounded-md p-1 text-[#172B3A] hover:bg-white disabled:opacity-40"
              disabled={zoom <= 1}
              aria-label="Zoom out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="min-w-[2.6rem] text-center font-semibold text-[#142B3B]">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.25, Number((z + 0.25).toFixed(2))))}
              className="rounded-md p-1 text-[#172B3A] hover:bg-white disabled:opacity-40"
              disabled={zoom >= 2.25}
              aria-label="Zoom in"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            {zoom > 1 && (
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="rounded-md p-1 text-[#172B3A] hover:bg-white"
                aria-label="Reset zoom"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={toggleFullscreen}
              className="rounded-md p-1 text-[#172B3A] hover:bg-white"
              aria-label={isFullscreen ? 'Exit fullscreen' : 'View fullscreen'}
            >
              {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
          </div>
        )}
      </div>

      {/* Scrollable zoom-safe canvas stage */}
      <div
        ref={stageRef}
        className={`relative overflow-auto rounded-xl bg-[#F4F7F5] p-2 ring-1 ring-[#DCE7E0] ${
          isFullscreen ? 'fixed inset-0 z-50 flex items-center justify-center rounded-none bg-[#09151B] p-4' : ''
        }`}
      >
        {isFullscreen && (
          <button
            type="button"
            onClick={toggleFullscreen}
            className="fixed right-4 top-4 z-50 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3.5 py-2 text-xs font-semibold text-[#142B3B] shadow-md"
          >
            <Minimize2 className="h-4 w-4" />
            Exit Fullscreen
          </button>
        )}
        <div className="flex min-h-[240px] items-center justify-center">
          <div
            className="relative inline-block origin-center transition-transform duration-150 ease-out"
            style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
          >
            <img
              src={imageSrc}
              alt={alt}
              className={`block h-auto ${maxHeightClass} w-auto max-w-full rounded-lg select-none`}
              draggable={false}
            />

            {/* Electric-Blue / Cyan Scanning Beam while backend CV is actively running */}
            {isProcessing && (
              <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg">
                <div className="absolute inset-0 bg-[#00A8FF]/[0.06]" />
                <div className="animate-cv-blue-scan absolute left-0 right-0 h-20">
                  <div className="h-full w-full bg-gradient-to-b from-transparent via-[#00D4FF]/25 to-[#00D4FF]/60" />
                  <div className="h-[2.5px] w-full bg-[#38BDF8] shadow-[0_0_16px_4px_rgba(0,212,255,0.85)]" />
                </div>
              </div>
            )}

            {/* Exact-aligned SVG contours, hatch patterns & distinct corner brackets */}
            {(hasReliableEvidence || hasRefContours) && (
              <svg
                className="pointer-events-none absolute inset-0 h-full w-full rounded-lg"
                viewBox="0 0 1000 1000"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <defs>
                  <pattern
                    id="cv-insect-hatch"
                    width="18"
                    height="18"
                    patternUnits="userSpaceOnUse"
                    patternTransform="rotate(45)"
                  >
                    <rect width="18" height="18" fill="rgba(249, 115, 22, 0.12)" />
                    <line x1="0" y1="0" x2="0" y2="18" stroke="rgba(249, 115, 22, 0.45)" strokeWidth="4" />
                  </pattern>
                </defs>

                {/* Healthy / reference tissue dashed contour (Teal) */}
                {hasRefContours &&
                  referenceContours.map((poly, idx) => {
                    if (!poly || poly.length < 3) return null;
                    const pts = poly.map(([px, py]) => `${(px * 1000).toFixed(1)},${(py * 1000).toFixed(1)}`).join(' ');
                    return (
                      <polygon
                        key={`ref_${idx}`}
                        points={pts}
                        fill="rgba(13, 148, 136, 0.05)"
                        stroke={HEALTHY_COLOR}
                        strokeWidth="2.4"
                        strokeDasharray="10 6"
                        vectorEffect="non-scaling-stroke"
                      />
                    );
                  })}

                {/* Real detected stress, lesion, hole, insect & physical damage regions */}
                {hasReliableEvidence &&
                  detections.slice(0, revealedCount).map((det, idx) => {
                    const style = FINDING_STYLES[det.kind] || DEFAULT_STYLE;
                    const [bx, by, bw, bh] = det.bbox_norm;
                    const x = bx * 1000;
                    const y = by * 1000;
                    const w = bw * 1000;
                    const h = bh * 1000;
                    const isActive = activeIdx === idx;
                    const polyPts =
                      det.contour_norm && det.contour_norm.length >= 3
                        ? det.contour_norm
                            .map(([px, py]) => `${(px * 1000).toFixed(1)},${(py * 1000).toFixed(1)}`)
                            .join(' ')
                        : null;

                    return (
                      <g key={`det_${idx}`}>
                        {polyPts ? (
                          <polygon
                            points={polyPts}
                            fill={style.fill}
                            stroke={style.stroke}
                            strokeWidth={isActive ? 3.2 : 2.0}
                            vectorEffect="non-scaling-stroke"
                          />
                        ) : (
                          <rect
                            x={x}
                            y={y}
                            width={w}
                            height={h}
                            fill={style.fill}
                            stroke={style.stroke}
                            strokeWidth={isActive ? 2.6 : 1.6}
                            strokeDasharray="6 4"
                            vectorEffect="non-scaling-stroke"
                          />
                        )}
                      </g>
                    );
                  })}
              </svg>
            )}

            {/* Non-overlapping readable HTML finding labels */}
            {hasReliableEvidence &&
              visibleLabels.map(({ idx, topPct, leftPct }) => {
                const det = detections[idx];
                const style = FINDING_STYLES[det.kind] || DEFAULT_STYLE;
                return (
                  <button
                    key={`lbl_${idx}`}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onMouseLeave={() => setActiveIdx(null)}
                    onFocus={() => setActiveIdx(idx)}
                    onBlur={() => setActiveIdx(null)}
                    style={{ top: `${topPct}%`, left: `${leftPct}%` }}
                    className={`absolute z-10 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-bold text-white shadow-sm transition sm:text-[10px] ${style.badgeBg}`}
                  >
                    {L[det.kind] || det.label}
                  </button>
                );
              })}
          </div>
        </div>
      </div>

      {/* Distinct Colour Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#526471]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full border-2 border-dashed border-[#0D9488]" />
            {L.healthy}
          </span>
          {Object.entries(FINDING_STYLES)
            .filter(([k]) => presentKinds.length === 0 || presentKinds.includes(k))
            .map(([k, st]) => (
              <span key={k} className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: st.stroke }} />
                {L[k] || st.label}
              </span>
            ))}
        </div>
        <span className="font-medium text-[#425763]">
          {detectionMessage ||
            (detections.length > 0
              ? `${detections.length} region(s) detected`
              : L.noDmg)}
        </span>
      </div>

      {/* Concise Detection Summary (grouped by category, no per-region list) */}
      {hasReliableEvidence && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center rounded-full bg-[#F2F7F4] px-2.5 py-1 text-[11px] font-semibold text-[#142B3B] ring-1 ring-[#D4E2DA]">
            {detections.length} {detections.length === 1 ? 'detection' : 'detections'}
          </span>
          {Array.from(
            detections.reduce((map, det) => {
              const key = det.kind || det.label;
              map.set(key, (map.get(key) || 0) + 1);
              return map;
            }, new Map<string, number>())
          ).map(([kind, count]) => {
            const st = FINDING_STYLES[kind] || DEFAULT_STYLE;
            return (
              <span
                key={`sum_${kind}`}
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ${st.chipClass}`}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: st.stroke }} />
                {L[kind] || st.label}
                <span className="opacity-75">• {count}</span>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
