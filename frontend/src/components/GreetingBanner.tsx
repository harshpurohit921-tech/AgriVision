import { useEffect, useState } from 'react';
import type { Translations } from '../lib/i18n';

export type DayPeriod = 'morning' | 'afternoon' | 'evening' | 'night';

export function getDayPeriod(date: Date = new Date()): DayPeriod {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

interface GreetingBannerProps {
  firstName: string;
  t: Translations;
  isSample?: boolean;
}

const PERIOD_STYLES: Record<
  DayPeriod,
  {
    bg: string;
    titleColor: string;
    subColor: string;
    horizonFill: string;
    horizonOpacity: string;
    borderColor: string;
  }
> = {
  morning: {
    bg: 'linear-gradient(105deg, #FFF5DB 0%, #FFE6B0 48%, #FFD68A 100%)',
    titleColor: 'text-[#163626]',
    subColor: 'text-[#3C503C]',
    horizonFill: '#456332',
    horizonOpacity: '0.45',
    borderColor: 'border-[#F2DFB4]/80',
  },
  afternoon: {
    bg: 'linear-gradient(105deg, #EAF6FF 0%, #CFE9FC 52%, #FFF0C2 100%)',
    titleColor: 'text-[#143043]',
    subColor: 'text-[#335266]',
    horizonFill: '#3B6F46',
    horizonOpacity: '0.38',
    borderColor: 'border-[#C8E1F4]/85',
  },
  evening: {
    bg: 'linear-gradient(105deg, #FFEBD6 0%, #FFC89E 52%, #D7A8C8 100%)',
    titleColor: 'text-[#2D1D2C]',
    subColor: 'text-[#523947]',
    horizonFill: '#463344',
    horizonOpacity: '0.46',
    borderColor: 'border-[#F2C7AE]/80',
  },
  night: {
    bg: 'linear-gradient(110deg, #102438 0%, #16334B 56%, #1B4250 100%)',
    titleColor: 'text-white',
    subColor: 'text-[#CFE1EA]',
    horizonFill: '#0B1A26',
    horizonOpacity: '0.78',
    borderColor: 'border-[#274B63]/80',
  },
};

function CelestialVisual({ period }: { period: DayPeriod }) {
  if (period === 'night') {
    return (
      <svg
        viewBox="0 0 110 80"
        className="h-20 w-28 shrink-0 select-none"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id="moonGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FFF7CC" stopOpacity="0.48" />
            <stop offset="55%" stopColor="#B8E0FF" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#B8E0FF" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle cx="68" cy="36" r="34" fill="url(#moonGlow)" />
        {/* Twinkling stars */}
        <circle cx="24" cy="18" r="1.6" fill="#FFF8D6" opacity="0.9" />
        <circle cx="38" cy="34" r="1.1" fill="#E3F2FF" opacity="0.8" />
        <circle cx="18" cy="42" r="1.2" fill="#FFF8D6" opacity="0.65" />
        <circle cx="96" cy="20" r="1.5" fill="#FFF8D6" opacity="0.85" />
        <circle cx="92" cy="46" r="1" fill="#E3F2FF" opacity="0.7" />
        <path
          d="M72 16a18 18 0 1 0 16 26 14.5 14.5 0 0 1-16-26Z"
          fill="#FFF4C2"
        />
      </svg>
    );
  }

  const sunColor =
    period === 'morning'
      ? '#FFB81C'
      : period === 'afternoon'
      ? '#FFCB2B'
      : '#FF8A3D';

  const rayColor =
    period === 'morning'
      ? '#FFCA45'
      : period === 'afternoon'
      ? '#FFE066'
      : '#FFA35E';

  const sunCy = period === 'morning' ? 46 : period === 'afternoon' ? 36 : 52;

  return (
    <svg
      viewBox="0 0 110 80"
      className="h-20 w-28 shrink-0 select-none"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`sunHalo-${period}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.95" />
          <stop offset="35%" stopColor={sunColor} stopOpacity="0.5" />
          <stop offset="100%" stopColor={sunColor} stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="68" cy={sunCy} r="36" fill={`url(#sunHalo-${period})`} />
      {/* Sun rays */}
      <g stroke={rayColor} strokeWidth="2.6" strokeLinecap="round" opacity="0.9">
        <line x1="68" y1={sunCy - 24} x2="68" y2={sunCy - 31} />
        <line x1="68" y1={sunCy + 24} x2="68" y2={sunCy + 31} />
        <line x1="44" y1={sunCy} x2="37" y2={sunCy} />
        <line x1="92" y1={sunCy} x2="99" y2={sunCy} />
        <line x1="51" y1={sunCy - 17} x2="46" y2={sunCy - 22} />
        <line x1="85" y1={sunCy - 17} x2="90" y2={sunCy - 22} />
        <line x1="51" y1={sunCy + 17} x2="46" y2={sunCy + 22} />
        <line x1="85" y1={sunCy + 17} x2="90" y2={sunCy + 22} />
      </g>
      <circle cx="68" cy={sunCy} r="17" fill={sunColor} />
      <circle cx="68" cy={sunCy} r="12" fill="#FFF1A8" opacity="0.45" />
      {/* Soft horizon mist for morning/evening */}
      {period !== 'afternoon' && (
        <ellipse cx="68" cy="68" rx="34" ry="8" fill="#FFFFFF" opacity="0.55" />
      )}
    </svg>
  );
}

export function GreetingBanner({ firstName, t, isSample }: GreetingBannerProps) {
  const [period, setPeriod] = useState<DayPeriod>(() => getDayPeriod());

  useEffect(() => {
    const id = window.setInterval(() => {
      setPeriod(getDayPeriod());
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const greetingText =
    period === 'morning'
      ? t.goodMorning
      : period === 'afternoon'
      ? t.goodAfternoon
      : period === 'evening'
      ? t.goodEvening
      : t.goodNight;

  const subtitleText =
    period === 'morning'
      ? t.greetingSubtitleMorning
      : period === 'afternoon'
      ? t.greetingSubtitleAfternoon
      : period === 'evening'
      ? t.greetingSubtitleEvening
      : t.greetingSubtitleNight;

  const style = PERIOD_STYLES[period];

  return (
    <section
      className={`relative overflow-hidden rounded-2xl border shadow-xs ${style.borderColor}`}
      style={{ background: style.bg }}
      aria-label="Greeting"
    >
      {/* Distant treeline silhouette along bottom */}
      <svg
        viewBox="0 0 600 44"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-8 w-full"
        aria-hidden="true"
      >
        <path
          d="M0 44 L0 32 Q40 24 85 31 Q130 38 178 29 Q220 22 258 31 Q300 39 348 27 Q372 20 395 28 Q420 14 446 25 Q470 18 492 28 Q535 20 600 29 L600 44 Z"
          fill={style.horizonFill}
          opacity={style.horizonOpacity}
        />
      </svg>

      <div className="relative z-10 flex items-center justify-between gap-2 px-4 py-3.5 sm:px-6 sm:py-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1
              className={`text-xl font-bold tracking-tight sm:text-2xl ${style.titleColor}`}
            >
              {greetingText}, {firstName}!
            </h1>
            {isSample && (
              <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#7A4B11] ring-1 ring-[#E2C275]/70">
                {t.sampleBadge}
              </span>
            )}
          </div>
          <p className={`mt-0.5 text-xs font-medium sm:text-sm ${style.subColor}`}>
            {subtitleText}
          </p>
        </div>

        <CelestialVisual period={period} />
      </div>
    </section>
  );
}
