import { useCallback, useEffect, useState } from 'react';
import { CloudRain, Droplets, Info, RefreshCw, Thermometer, Wind } from 'lucide-react';
import { API_BASE_URL, getAccessToken } from '../lib/api';
import { useAuth } from '../lib/auth';

interface WeatherPayload {
  available: boolean;
  source?: string;
  location?: string | null;
  last_updated?: string | null;
  error?: string | null;
  current?: {
    temperature_c: number | null;
    humidity_percent: number | null;
    rainfall_mm: number | null;
    wind_speed_kmh: number | null;
    condition?: string;
  } | null;
}

const TXT = {
  en: {
    title: 'Environmental Intelligence',
    temp: 'Temperature',
    humidity: 'Humidity',
    rainfall: 'Rainfall',
    wind: 'Wind Speed',
    refresh: 'Refresh',
    noLocation: 'Link a farm with a saved location or GPS coordinates in My Farm to load live weather.',
    loading: 'Loading live weather…',
    source: 'Source',
    updated: 'Updated',
  },
  hi: {
    title: 'पर्यावरण जानकारी',
    temp: 'तापमान',
    humidity: 'आर्द्रता',
    rainfall: 'वर्षा',
    wind: 'हवा की गति',
    refresh: 'रिफ़्रेश',
    noLocation: 'लाइव मौसम देखने के लिए मेरे खेत में स्थान या GPS निर्देशांक जोड़ें।',
    loading: 'लाइव मौसम लोड हो रहा है…',
    source: 'स्रोत',
    updated: 'अपडेट',
  },
  mr: {
    title: 'पर्यावरण माहिती',
    temp: 'तापमान',
    humidity: 'आर्द्रता',
    rainfall: 'पाऊस',
    wind: 'वाऱ्याचा वेग',
    refresh: 'रिफ्रेश',
    noLocation: 'थेट हवामान पाहण्यासाठी माझ्या शेतात ठिकाण किंवा GPS निर्देशांक जोडा.',
    loading: 'थेट हवामान लोड होत आहे…',
    source: 'स्रोत',
    updated: 'अद्यतन',
  },
};

export function EnvironmentalCard({
  farmId,
  location,
  previewMode = false,
}: {
  farmId?: string | null;
  location?: string | null;
  previewMode?: boolean;
}) {
  const { locale } = useAuth();
  const L = TXT[locale === 'hi' || locale === 'mr' ? locale : 'en'];

  const [weather, setWeather] = useState<WeatherPayload | null>(null);
  const [loading, setLoading] = useState(false);

  const loadWeather = useCallback(async () => {
    if (previewMode || (!farmId && !location?.trim())) {
      setWeather(null);
      return;
    }
    const token = await getAccessToken();
    if (!token) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (farmId) params.set('farm_id', farmId);
      if (location?.trim()) params.set('location', location.trim());
      const res = await fetch(`${API_BASE_URL}/api/v1/intelligence/weather?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.data) {
        setWeather(json.data as WeatherPayload);
      } else {
        setWeather({
          available: false,
          error: json?.detail || json?.error || `HTTP ${res.status}`,
        });
      }
    } catch {
      setWeather({ available: false, error: 'Unable to reach weather service.' });
    } finally {
      setLoading(false);
    }
  }, [farmId, location, previewMode]);

  useEffect(() => {
    void loadWeather();
  }, [loadWeather]);

  const hasQuery = Boolean(!previewMode && (farmId || location?.trim()));

  return (
    <section className="rounded-2xl border border-[#DCE7E0] bg-white p-4 shadow-2xs sm:p-5 print:break-inside-avoid">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-[#142B3B]">{L.title}</h2>
        {hasQuery && (
          <button
            type="button"
            onClick={() => void loadWeather()}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-full border border-[#DCE7E0] bg-[#FAFCFB] px-2.5 py-1 text-[11px] font-semibold text-[#176B45] hover:bg-[#EDF8F1] disabled:opacity-60 print:hidden"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            {L.refresh}
          </button>
        )}
      </div>

      {!hasQuery ? (
        <div className="flex items-start gap-2 rounded-xl bg-[#F4F7F5] px-3 py-2.5 text-xs text-[#526471]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0D9488]" />
          <span>{L.noLocation}</span>
        </div>
      ) : loading && !weather ? (
        <p className="text-xs text-[#526471]">{L.loading}</p>
      ) : weather?.available && weather.current ? (
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <Tile icon={<Thermometer className="h-4 w-4 text-[#D97706]" />} label={L.temp} value={`${weather.current.temperature_c ?? '—'} °C`} />
            <Tile icon={<Droplets className="h-4 w-4 text-[#0284C7]" />} label={L.humidity} value={`${weather.current.humidity_percent ?? '—'} %`} />
            <Tile icon={<CloudRain className="h-4 w-4 text-[#0D9488]" />} label={L.rainfall} value={`${weather.current.rainfall_mm ?? '—'} mm`} />
            <Tile icon={<Wind className="h-4 w-4 text-[#176B45]" />} label={L.wind} value={`${weather.current.wind_speed_kmh ?? '—'} km/h`} />
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-2 rounded-xl bg-[#FFFBEB] px-3 py-2.5 text-xs text-[#92400E]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
          <span>{weather?.error || L.noLocation}</span>
        </div>
      )}
    </section>
  );
}

function Tile({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-[#E6EFEA] bg-[#F8FBF9] px-3 py-2.5 text-center">
      <div className="mx-auto flex h-7 w-7 items-center justify-center rounded-full bg-white shadow-2xs">
        {icon}
      </div>
      <p className="mt-1.5 text-[11px] font-medium text-[#526471]">{label}</p>
      <p className="text-sm font-extrabold text-[#142B3B] sm:text-base">{value}</p>
    </div>
  );
}
