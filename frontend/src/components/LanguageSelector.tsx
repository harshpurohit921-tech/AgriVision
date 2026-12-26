import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Globe, Search } from 'lucide-react';
import {
  LOCALE_ENGLISH_NAMES,
  LOCALE_LABELS,
  SUPPORTED_LOCALES,
  type Locale,
} from '../lib/i18n';

interface LanguageSelectorProps {
  value: Locale;
  onChange: (next: Locale) => void;
  variant?: 'pill' | 'full';
  align?: 'left' | 'right';
}

/**
 * Unified, searchable, floating popover language selector for all 13 languages.
 * Never shifts or expands surrounding page layout; closes on select, outside click, or Escape.
 */
const SELECTOR_UI: Record<Locale, { search: string; empty: string }> = {
  en: { search: 'Search language…', empty: 'No language found' },
  hi: { search: 'भाषा खोजें…', empty: 'कोई भाषा नहीं मिली' },
  mr: { search: 'भाषा शोधा…', empty: 'भाषा आढळली नाही' },
  bn: { search: 'ভাষা খুঁজুন…', empty: 'কোনো ভাষা পাওয়া যায়নি' },
  te: { search: 'భాషను వెతకండి…', empty: 'భాష కనుగొనబడలేదు' },
  ta: { search: 'மொழியைத் தேடுக…', empty: 'மொழி கிடைக்கவில்லை' },
  gu: { search: 'ભાષા શોધો…', empty: 'કોઈ ભાષા મળી નથી' },
  kn: { search: 'ಭಾಷೆ ಹುಡುಕಿ…', empty: 'ಭಾಷೆ ಕಂಡುಬಂದಿಲ್ಲ' },
  ml: { search: 'ഭാഷ തിരയുക…', empty: 'ഭാഷ കണ്ടെത്തിയില്ല' },
  pa: { search: 'ਭਾਸ਼ਾ ਖੋਜੋ…', empty: 'ਕੋਈ ਭਾਸ਼ਾ ਨਹੀਂ ਮਿਲੀ' },
  ur: { search: 'زبان تلاش کریں…', empty: 'کوئی زبان نہیں ملی' },
  or: { search: 'ଭାଷା ଖୋଜନ୍ତୁ…', empty: 'କୌଣସି ଭାଷା ମିଳିଲା ନାହିଁ' },
  as: { search: 'ভাষা বিচাৰক…', empty: 'কোনো ভাষা পোৱা নগ’ল' },
};

export function LanguageSelector({
  value,
  onChange,
  variant = 'pill',
  align = 'right',
}: LanguageSelectorProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const timer = window.setTimeout(() => searchRef.current?.focus(), 20);
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return SUPPORTED_LOCALES;
    return SUPPORTED_LOCALES.filter(
      (code) =>
        LOCALE_LABELS[code].toLowerCase().includes(q) ||
        LOCALE_ENGLISH_NAMES[code].toLowerCase().includes(q) ||
        code.toLowerCase().includes(q)
    );
  }, [query]);

  return (
    <div ref={rootRef} className={`relative ${variant === 'full' ? 'w-full' : 'inline-block'}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={
          variant === 'full'
            ? 'flex w-full items-center justify-between gap-2 rounded-xl border border-[#D4E2DA] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#142B3B] shadow-2xs transition hover:border-[#176B45]/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45]'
            : 'inline-flex h-8 items-center gap-1.5 rounded-full border border-[#D7E2DC] bg-white px-2.5 text-xs font-medium text-[#172B3A] transition hover:border-[#176B45]/60 hover:bg-[#F7FBF8] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45] sm:h-9 sm:px-3'
        }
      >
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <Globe className="h-3.5 w-3.5 shrink-0 text-[#176B45]" aria-hidden="true" />
          <span className="truncate">{LOCALE_LABELS[value]}</span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#5D727D] transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          className={`animate-modal-in absolute z-50 mt-2 w-60 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-[#DCE7E0] bg-white shadow-xl ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
          role="dialog"
          aria-label="Language selector"
        >
          {/* Search filter input */}
          <div className="border-b border-[#EEF3F0] p-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#647882]" />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={SELECTOR_UI[value].search}
                className="w-full rounded-lg border border-[#DCE7E0] bg-[#F8FBF9] py-1.5 pl-8 pr-2.5 text-xs text-[#142B3B] placeholder-[#7C8F98] focus:border-[#176B45] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* Vertically scrollable 13-language list */}
          <ul className="max-h-64 overflow-y-auto py-1" role="listbox">
            {filtered.length === 0 ? (
              <li className="px-3 py-3 text-center text-xs text-[#647882]">
                {SELECTOR_UI[value].empty}
              </li>
            ) : (
              filtered.map((code) => {
                const active = value === code;
                return (
                  <li key={code}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => {
                        onChange(code);
                        setOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition ${
                        active
                          ? 'bg-[#EBF6F0] text-[#176B45]'
                          : 'text-[#1E3543] hover:bg-[#F5F9F7]'
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold leading-tight">
                          {LOCALE_LABELS[code]}
                        </span>
                        {code !== 'en' && (
                          <span className="block truncate text-[10px] text-[#647882]">
                            {LOCALE_ENGLISH_NAMES[code]}
                          </span>
                        )}
                      </span>
                      {active && <Check className="h-4 w-4 shrink-0 text-[#176B45]" />}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
