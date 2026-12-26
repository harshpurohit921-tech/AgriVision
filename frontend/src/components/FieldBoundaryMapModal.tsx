import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, RotateCcw, Save, Trash2 } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { Modal } from './Modal';

export interface GeoJsonPolygon {
  type: 'Polygon';
  coordinates: number[][][]; // [[[lon, lat], ...]]
}

interface FieldBoundaryMapModalProps {
  fieldName: string;
  initialBoundary?: GeoJsonPolygon | null;
  initialCenter?: [number, number] | null; // [lat, lon]
  onCancel: () => void;
  onSave: (geojson: GeoJsonPolygon | null, areaAcres: number | null) => void;
  saving?: boolean;
}

const TXT = {
  en: {
    title: 'Field Boundary Map',
    hint: 'Click on the map to add boundary corners (at least 3 points).',
    gps: 'My GPS',
    undo: 'Undo',
    clear: 'Clear',
    save: 'Save Boundary',
    cancel: 'Cancel',
    points: 'points',
    area: 'Est. Area',
    ac: 'Ac',
    minPts: 'Add at least 3 corner points to form a boundary polygon, or Clear to remove.',
    gpsErr: 'Could not read device GPS location.',
  },
  hi: {
    title: 'खेत की सीमा मानचित्र',
    hint: 'सीमा के कोने जोड़ने के लिए मानचित्र पर क्लिक करें (कम से कम 3 बिंदु)।',
    gps: 'मेरा GPS',
    undo: 'पीछे हटें',
    clear: 'साफ़ करें',
    save: 'सीमा सहेजें',
    cancel: 'रद्द करें',
    points: 'बिंदु',
    area: 'अनुमानित क्षेत्र',
    ac: 'एकड़',
    minPts: 'सीमा बनाने के लिए कम से कम 3 कोने जोड़ें, या हटाने के लिए साफ़ करें।',
    gpsErr: 'डिवाइस GPS स्थान नहीं मिल सका।',
  },
  mr: {
    title: 'शेताची सीमा नकाशा',
    hint: 'सीमेचे कोपरे जोडण्यासाठी नकाशावर क्लिक करा (किमान 3 बिंदू).',
    gps: 'माझे GPS',
    undo: 'मागे घ्या',
    clear: 'साफ करा',
    save: 'सीमा जतन करा',
    cancel: 'रद्द करा',
    points: 'बिंदू',
    area: 'अंदाजे क्षेत्र',
    ac: 'एकर',
    minPts: 'सीमा तयार करण्यासाठी किमान 3 बिंदू जोडा, किंवा काढण्यासाठी साफ करा.',
    gpsErr: 'डिव्हाइस GPS स्थान मिळू शकले नाही.',
  },
};

function computeSphericalAreaAcres(latLngs: Array<[number, number]>): number {
  if (latLngs.length < 3) return 0;
  const R = 6378137; // WGS84 Earth radius (meters)
  let total = 0;
  for (let i = 0; i < latLngs.length; i += 1) {
    const [lat1, lon1] = latLngs[i];
    const [lat2, lon2] = latLngs[(i + 1) % latLngs.length];
    const p1Lat = (lat1 * Math.PI) / 180;
    const p2Lat = (lat2 * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    total += dLon * (2 + Math.sin(p1Lat) + Math.sin(p2Lat));
  }
  const areaSqM = Math.abs((total * R * R) / 2);
  return Number((areaSqM / 4046.8564224).toFixed(2));
}

function parseInitialPoints(geo?: GeoJsonPolygon | null): Array<[number, number]> {
  const ring = geo?.coordinates?.[0];
  if (!Array.isArray(ring) || ring.length < 3) return [];
  const pts: Array<[number, number]> = ring.map(([lon, lat]) => [lat, lon]);
  // Strip closing duplicate vertex if present
  if (pts.length >= 2) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) {
      pts.pop();
    }
  }
  return pts;
}

export function FieldBoundaryMapModal({
  fieldName,
  initialBoundary,
  initialCenter,
  onCancel,
  onSave,
  saving = false,
}: FieldBoundaryMapModalProps) {
  const { locale } = useAuth();
  const LTXT = TXT[locale === 'hi' || locale === 'mr' ? locale : 'en'];

  const mapDivRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const polygonRef = useRef<L.Polygon | null>(null);
  const markersRef = useRef<L.CircleMarker[]>([]);

  const [points, setPoints] = useState<Array<[number, number]>>(() =>
    parseInitialPoints(initialBoundary)
  );
  const [error, setError] = useState<string | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);

  const areaAcres = computeSphericalAreaAcres(points);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapDivRef.current || mapRef.current) return;
    const initPts = parseInitialPoints(initialBoundary);
    const center: [number, number] =
      initPts[0] ?? initialCenter ?? [20.5937, 78.9629];
    const zoom = initPts[0] ? 16 : initialCenter ? 15 : 5;

    const map = L.map(mapDivRef.current, { center, zoom });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      setError(null);
      setPoints((prev) => [...prev, [Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6))]]);
    });

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Re-render polygon + vertex markers whenever points change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    if (polygonRef.current) {
      polygonRef.current.remove();
      polygonRef.current = null;
    }

    points.forEach((pt, idx) => {
      const mk = L.circleMarker(pt, {
        radius: idx === 0 ? 7 : 5.5,
        color: '#0D9488',
        fillColor: '#FFFFFF',
        fillOpacity: 1,
        weight: 2.5,
      }).addTo(map);
      markersRef.current.push(mk);
    });

    if (points.length >= 2) {
      polygonRef.current = L.polygon(points, {
        color: '#0D9488',
        fillColor: '#0D9488',
        fillOpacity: 0.2,
        weight: 2.5,
      }).addTo(map);
    }
  }, [points]);

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setError(LTXT.gpsErr);
      return;
    }
    setGpsLoading(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const ll: [number, number] = [pos.coords.latitude, pos.coords.longitude];
        mapRef.current?.setView(ll, 17);
        setGpsLoading(false);
      },
      () => {
        setError(LTXT.gpsErr);
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSave = () => {
    if (points.length === 0) {
      onSave(null, null);
      return;
    }
    if (points.length < 3) {
      setError(LTXT.minPts);
      return;
    }
    const ring = [...points.map(([lat, lon]) => [lon, lat]), [points[0][1], points[0][0]]];
    const geojson: GeoJsonPolygon = { type: 'Polygon', coordinates: [ring] };
    onSave(geojson, areaAcres > 0 ? areaAcres : null);
  };

  return (
    <Modal
      title={`${LTXT.title} — ${fieldName}`}
      onClose={onCancel}
      maxWidthClass="max-w-2xl"
      hideFooterButton
    >
      <div className="space-y-3">
        <p className="text-xs text-[#526471]">{LTXT.hint}</p>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleUseGps}
              disabled={gpsLoading}
              className="inline-flex items-center gap-1 rounded-lg border border-[#CBE4D4] bg-[#EDF8F1] px-2.5 py-1.5 text-xs font-semibold text-[#176B45] hover:bg-[#DCF2E5] disabled:opacity-60"
            >
              <Crosshair className="h-3.5 w-3.5" />
              {gpsLoading ? '…' : LTXT.gps}
            </button>
            <button
              type="button"
              onClick={() => setPoints((p) => p.slice(0, -1))}
              disabled={points.length === 0}
              className="inline-flex items-center gap-1 rounded-lg border border-[#DCE7E0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#384D59] disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {LTXT.undo}
            </button>
            <button
              type="button"
              onClick={() => setPoints([])}
              disabled={points.length === 0}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E5D4D4] bg-white px-2.5 py-1.5 text-xs font-semibold text-red-700 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {LTXT.clear}
            </button>
          </div>
          <div className="text-xs font-semibold text-[#142B3B]">
            {points.length} {LTXT.points}
            {areaAcres > 0 ? ` • ${LTXT.area}: ${areaAcres} ${LTXT.ac}` : ''}
          </div>
        </div>

        {error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>
        )}

        <div
          ref={mapDivRef}
          className="h-[340px] w-full overflow-hidden rounded-xl border border-[#CBE4D4] bg-[#F2F7F4]"
        />

        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 rounded-xl border border-[#DCE7E0] px-4 py-2.5 text-sm font-semibold text-[#172B3A] hover:bg-[#F2F7F4]"
          >
            {LTXT.cancel}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#176B45] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#125637] disabled:opacity-65"
          >
            <Save className="h-4 w-4" />
            {LTXT.save}
          </button>
        </div>
      </div>
    </Modal>
  );
}
