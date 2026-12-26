-- AgriVision Migration 003: Multi-Farm Scan Associations & Field GeoJSON Boundaries
-- Safe, idempotent migration (uses IF NOT EXISTS / ADD COLUMN IF NOT EXISTS)

-- 1. Junction table so ONE scan can be associated with ZERO, ONE, or MULTIPLE farms/fields
CREATE TABLE IF NOT EXISTS public.scan_farm_links (
    id          TEXT PRIMARY KEY,
    user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    scan_id     TEXT NOT NULL REFERENCES public.scans(id) ON DELETE CASCADE,
    farm_id     TEXT NOT NULL REFERENCES public.farms(id) ON DELETE CASCADE,
    field_id    TEXT REFERENCES public.fields(id) ON DELETE SET NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_scan_farm_links_user ON public.scan_farm_links (user_id);
CREATE INDEX IF NOT EXISTS idx_scan_farm_links_scan ON public.scan_farm_links (scan_id);
CREATE INDEX IF NOT EXISTS idx_scan_farm_links_farm ON public.scan_farm_links (farm_id);

-- Prevent duplicate links for the same (scan, farm, field) or (scan, farm, NULL)
CREATE UNIQUE INDEX IF NOT EXISTS uq_scan_farm_links_with_field
    ON public.scan_farm_links (scan_id, farm_id, field_id)
    WHERE field_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_scan_farm_links_no_field
    ON public.scan_farm_links (scan_id, farm_id)
    WHERE field_id IS NULL;

ALTER TABLE public.scan_farm_links ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'scan_farm_links' AND policyname = 'scan_farm_links_select_own') THEN
        CREATE POLICY scan_farm_links_select_own ON public.scan_farm_links FOR SELECT USING (auth.uid() = user_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'scan_farm_links' AND policyname = 'scan_farm_links_insert_own') THEN
        CREATE POLICY scan_farm_links_insert_own ON public.scan_farm_links FOR INSERT WITH CHECK (auth.uid() = user_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'scan_farm_links' AND policyname = 'scan_farm_links_update_own') THEN
        CREATE POLICY scan_farm_links_update_own ON public.scan_farm_links FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'scan_farm_links' AND policyname = 'scan_farm_links_delete_own') THEN
        CREATE POLICY scan_farm_links_delete_own ON public.scan_farm_links FOR DELETE USING (auth.uid() = user_id);
    END IF;
END $$;

-- 2. Real GeoJSON polygon boundary storage on fields + optional GPS lat/lon on farms
ALTER TABLE public.fields ADD COLUMN IF NOT EXISTS boundary_geojson JSONB NULL;
ALTER TABLE public.farms  ADD COLUMN IF NOT EXISTS location_lat DOUBLE PRECISION NULL;
ALTER TABLE public.farms  ADD COLUMN IF NOT EXISTS location_lon DOUBLE PRECISION NULL;
