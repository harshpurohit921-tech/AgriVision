-- =============================================================================
-- AgriVision — Phase 5: Soil Records & Environmental Context Migration
-- Migration: 002_weather_soil_multimodal.sql
-- Safe & idempotent (uses IF NOT EXISTS / DROP POLICY IF EXISTS).
-- =============================================================================

create table if not exists public.soil_records (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  farm_id text not null references public.farms(id) on delete cascade,
  field_id text references public.fields(id) on delete set null,
  source_type text not null default 'farmer_entered'
    check (source_type in ('measured', 'farmer_entered', 'lab_report', 'estimated')),
  soil_type text,
  moisture_percent numeric(5, 2) check (moisture_percent is null or (moisture_percent >= 0 and moisture_percent <= 100)),
  ph numeric(4, 2) check (ph is null or (ph >= 0 and ph <= 14)),
  nitrogen_kg_ha numeric(8, 2) check (nitrogen_kg_ha is null or nitrogen_kg_ha >= 0),
  phosphorus_kg_ha numeric(8, 2) check (phosphorus_kg_ha is null or phosphorus_kg_ha >= 0),
  potassium_kg_ha numeric(8, 2) check (potassium_kg_ha is null or potassium_kg_ha >= 0),
  organic_matter_percent numeric(5, 2) check (organic_matter_percent is null or (organic_matter_percent >= 0 and organic_matter_percent <= 100)),
  lab_report_file_name text,
  lab_report_storage_path text,
  notes text not null default '',
  sampled_at date,
  created_at timestamptz not null default now()
);

create index if not exists idx_soil_records_user_id on public.soil_records(user_id);
create index if not exists idx_soil_records_farm_id on public.soil_records(farm_id);
create index if not exists idx_soil_records_field_id on public.soil_records(field_id);
create index if not exists idx_soil_records_created_at on public.soil_records(created_at desc);

alter table public.soil_records enable row level security;

drop policy if exists "soil_records_select_own" on public.soil_records;
create policy "soil_records_select_own" on public.soil_records
  for select using (auth.uid() = user_id);

drop policy if exists "soil_records_insert_own" on public.soil_records;
create policy "soil_records_insert_own" on public.soil_records
  for insert with check (auth.uid() = user_id);

drop policy if exists "soil_records_update_own" on public.soil_records;
create policy "soil_records_update_own" on public.soil_records
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "soil_records_delete_own" on public.soil_records;
create policy "soil_records_delete_own" on public.soil_records
  for delete using (auth.uid() = user_id);
