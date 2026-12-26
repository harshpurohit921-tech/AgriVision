import { BarChart3, Camera, Home, Sprout, User } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { prefetchWorkspaceData } from '../lib/farmData';
import type { Translations } from '../lib/i18n';
import agriLogo from '../assets/agrivision-logo.png';

export type NavItemId = 'home' | 'scan' | 'farm' | 'insights' | 'profile';

interface NavProps {
  active: NavItemId;
  onSelect: (id: NavItemId) => void;
  t: Translations;
}

const ITEMS: Array<{
  id: NavItemId;
  labelKey: keyof Pick<
    Translations,
    'navHome' | 'navScan' | 'navMyFarm' | 'navInsights' | 'navProfile'
  >;
  Icon: typeof Home;
}> = [
  { id: 'home', labelKey: 'navHome', Icon: Home },
  { id: 'scan', labelKey: 'navScan', Icon: Camera },
  { id: 'farm', labelKey: 'navMyFarm', Icon: Sprout },
  { id: 'insights', labelKey: 'navInsights', Icon: BarChart3 },
  { id: 'profile', labelKey: 'navProfile', Icon: User },
];

/**
 * Signature 5-item AgriVision navigation:
 * - Mobile / Tablet: Fixed deep forest-green bottom bar with raised glowing circular Scan button.
 * - Desktop (lg+): Clean responsive left rail preserving the exact green palette & 5 items.
 */
export function AppNavigation({ active, onSelect, t }: NavProps) {
  const { user } = useAuth();
  const handlePrefetch = (id: NavItemId) => {
    if (!user?.id) return;
    if (id === 'farm' || id === 'scan' || id === 'insights') {
      prefetchWorkspaceData(user.id);
    }
  };
  return (
    <>
      {/* Desktop sidebar (lg+) */}
      <aside
        className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-[#DCE7E0] lg:bg-white"
        aria-label="Primary navigation"
      >
        <div className="flex h-20 items-center border-b border-[#EBF2EE] px-5">
          <img
            src={agriLogo}
            alt="AgriVision"
            className="h-10 w-auto object-contain"
          />
        </div>

        <nav className="flex flex-1 flex-col gap-1.5 px-3 py-5">
          {ITEMS.map(({ id, labelKey, Icon }) => {
            const isActive = active === id;
            const isScan = id === 'scan';

            if (isScan) {
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelect(id)}
                  onMouseEnter={() => handlePrefetch(id)}
                  onFocus={() => handlePrefetch(id)}
                  className={`my-2 flex w-full items-center gap-3 rounded-xl px-4 py-3 text-left text-sm font-semibold text-white shadow-sm transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45] focus-visible:ring-offset-2 ${
                    isActive
                      ? 'bg-[#125637] ring-2 ring-[#7AE265]'
                      : 'bg-[#176B45] ring-2 ring-[#7AE265]/65 hover:bg-[#125637]'
                  }`}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#176B45]">
                    <Icon className="h-4 w-4" strokeWidth={2.4} />
                  </span>
                  <span>{t[labelKey]}</span>
                </button>
              );
            }

            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelect(id)}
                onMouseEnter={() => handlePrefetch(id)}
                onFocus={() => handlePrefetch(id)}
                className={`flex w-full items-center gap-3 rounded-xl px-4 py-2.5 text-left text-sm font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#176B45] ${
                  isActive
                    ? 'bg-[#E6F4EC] font-semibold text-[#176B45]'
                    : 'text-[#425763] hover:bg-[#F3F8F5] hover:text-[#142B3B]'
                }`}
                aria-current={isActive ? 'page' : undefined}
              >
                <Icon
                  className="h-5 w-5 shrink-0"
                  strokeWidth={isActive ? 2.4 : 2}
                />
                <span>{t[labelKey]}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#EBF2EE] px-5 py-4 text-[11px] leading-relaxed text-[#647882]">
          AgriVision
        </div>
      </aside>

      {/* Mobile & Tablet bottom navigation bar (< lg) */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 px-0 pb-0 lg:hidden"
        aria-label="Bottom navigation"
      >
        <div className="mx-auto max-w-2xl rounded-t-[26px] bg-[#176B45] px-2 pb-[max(0.55rem,env(safe-area-inset-bottom))] pt-1.5 shadow-[0_-6px_24px_rgba(14,56,36,0.2)]">
          <div className="grid grid-cols-5 items-end">
            {ITEMS.map(({ id, labelKey, Icon }) => {
              const isActive = active === id;
              const isScan = id === 'scan';

              if (isScan) {
                return (
                  <div key={id} className="flex flex-col items-center">
                    <button
                      type="button"
                      onClick={() => onSelect(id)}
                      className="scan-btn-glow -mt-6 flex h-14 w-14 items-center justify-center rounded-full border-[4px] border-[#78E265] bg-white text-[#176B45] transition active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#176B45]"
                      aria-label={t[labelKey]}
                    >
                      <Icon className="h-7 w-7" strokeWidth={2.4} />
                    </button>
                    <span className="mt-1 text-[11px] font-medium text-white/95">
                      {t[labelKey]}
                    </span>
                  </div>
                );
              }

              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelect(id)}
                  className={`mx-auto flex w-full max-w-[76px] flex-col items-center justify-center rounded-2xl px-1.5 py-2 transition active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                    isActive
                      ? 'bg-[#2D8A5E] text-white shadow-inner'
                      : 'text-white/85 hover:bg-white/10 hover:text-white'
                  }`}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <Icon className="h-5 w-5" strokeWidth={isActive ? 2.4 : 2} />
                  <span
                    className={`mt-1 truncate text-[11px] ${
                      isActive ? 'font-semibold' : 'font-medium'
                    }`}
                  >
                    {t[labelKey]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </nav>
    </>
  );
}
