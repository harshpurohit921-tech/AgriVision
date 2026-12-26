-- =============================================================================
-- AgriVision — Initial Supabase PostgreSQL Schema, RLS & Storage Policies
-- Migration: 001_initial_schema.sql
-- Safe & idempotent (uses IF NOT EXISTS / DROP POLICY IF EXISTS).
-- Run this in Supabase SQL Editor OR via Supabase MCP once authenticated.
-- =============================================================================

-- Enable pgcrypto for gen_random_uuid() if not already enabled
create extension if not exists pgcrypto;

-- Shared updated_at trigger helper
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. PROFILES
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text,
  region text,
  preferred_language text not null default 'en'
    check (preferred_language in ('en', 'hi', 'mr')),
  area_unit text not null default 'acres'
    check (area_unit in ('acres', 'hectares')),
  primary_crops text[] not null default '{}',
  default_farm_id text,
  notifications_enabled boolean not null default true,
  notify_crop_alerts boolean not null default true,
  notify_scan_updates boolean not null default true,
  notify_weekly_summary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();

-- Auto-create profile row when a new auth user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, phone)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''),
    new.phone
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- -----------------------------------------------------------------------------
-- 2. FARMS
-- -----------------------------------------------------------------------------
create table if not exists public.farms (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) >= 1),
  subtitle text not null default '',
  location text not null default '',
  total_area_acres numeric(10, 2) check (total_area_acres is null or total_area_acres > 0),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_farms_user_id on public.farms(user_id);
create index if not exists idx_farms_updated_at on public.farms(updated_at desc);

drop trigger if exists trg_farms_updated_at on public.farms;
create trigger trg_farms_updated_at
  before update on public.farms
  for each row execute function public.handle_updated_at();

alter table public.farms enable row level security;

drop policy if exists "farms_select_own" on public.farms;
create policy "farms_select_own" on public.farms
  for select using (auth.uid() = user_id);

drop policy if exists "farms_insert_own" on public.farms;
create policy "farms_insert_own" on public.farms
  for insert with check (auth.uid() = user_id);

drop policy if exists "farms_update_own" on public.farms;
create policy "farms_update_own" on public.farms
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "farms_delete_own" on public.farms;
create policy "farms_delete_own" on public.farms
  for delete using (auth.uid() = user_id);

-- -----------------------------------------------------------------------------
-- 3. FIELDS
-- -----------------------------------------------------------------------------
create table if not exists public.fields (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  farm_id text not null references public.farms(id) on delete cascade,
  name text not null check (char_length(trim(name)) >= 1),
  crop_type text not null default '',
  variety text not null default '',
  growth_stage text not null default '',
  planting_date date,
  area_acres numeric(10, 2) check (area_acres is null or area_acres > 0),
  status text not null default 'unassessed'
    check (status in ('unassessed', 'healthy', 'attention')),
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_fields_user_id on public.fields(user_id);
create index if not exists idx_fields_farm_id on public.fields(farm_id);
create index if not exists idx_fields_status on public.fields(status);

drop trigger if exists trg_fields_updated_at on public.fields;
create trigger trg_fields_updated_at
  before update on public.fields
  for each row execute function public.handle_updated_at();

alter table public.fields enable row level security;

drop policy if exists "fields_select_own" on public.fields;
create policy "fields_select_own" on public.fields
  for select using (auth.uid() = user_id);

drop policy if exists "fields_insert_own" on public.fields;
create policy "fields_insert_own" on public.fields
  for insert with check (auth.uid() = user_id);

drop policy if exists "fields_update_own" on public.fields;
create policy "fields_update_own" on public.fields
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "fields_delete_own" on public.fields;
create policy "fields_delete_own" on public.fields
  for delete using (auth.uid() = user_id);

-- -----------------------------------------------------------------------------
-- 4. OBSERVATIONS
-- -----------------------------------------------------------------------------
create table if not exists public.observations (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  farm_id text not null references public.farms(id) on delete cascade,
  field_id text references public.fields(id) on delete set null,
  note text not null check (char_length(trim(note)) >= 1),
  status_tag text not null default 'unassessed'
    check (status_tag in ('unassessed', 'healthy', 'attention')),
  created_at timestamptz not null default now()
);

create index if not exists idx_observations_user_id on public.observations(user_id);
create index if not exists idx_observations_farm_id on public.observations(farm_id);
create index if not exists idx_observations_field_id on public.observations(field_id);
create index if not exists idx_observations_created_at on public.observations(created_at desc);

alter table public.observations enable row level security;

drop policy if exists "observations_select_own" on public.observations;
create policy "observations_select_own" on public.observations
  for select using (auth.uid() = user_id);

drop policy if exists "observations_insert_own" on public.observations;
create policy "observations_insert_own" on public.observations
  for insert with check (auth.uid() = user_id);

drop policy if exists "observations_update_own" on public.observations;
create policy "observations_update_own" on public.observations
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "observations_delete_own" on public.observations;
create policy "observations_delete_own" on public.observations
  for delete using (auth.uid() = user_id);

-- -----------------------------------------------------------------------------
-- 5. SCANS
-- -----------------------------------------------------------------------------
create table if not exists public.scans (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  farm_id text references public.farms(id) on delete set null,
  field_id text references public.fields(id) on delete set null,
  method text not null check (method in ('single', 'multiple', 'live', 'video')),
  file_names text[] not null default '{}',
  storage_paths text[] not null default '{}',
  total_size_bytes bigint not null default 0 check (total_size_bytes >= 0),
  media_count integer not null default 1 check (media_count >= 1),
  crop_type text,
  growth_stage text,
  note text,
  status text not null default 'pending_backend'
    check (status in ('pending_backend', 'processing', 'completed', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_scans_user_id on public.scans(user_id);
create index if not exists idx_scans_farm_id on public.scans(farm_id);
create index if not exists idx_scans_field_id on public.scans(field_id);
create index if not exists idx_scans_created_at on public.scans(created_at desc);

drop trigger if exists trg_scans_updated_at on public.scans;
create trigger trg_scans_updated_at
  before update on public.scans
  for each row execute function public.handle_updated_at();

alter table public.scans enable row level security;

drop policy if exists "scans_select_own" on public.scans;
create policy "scans_select_own" on public.scans
  for select using (auth.uid() = user_id);

drop policy if exists "scans_insert_own" on public.scans;
create policy "scans_insert_own" on public.scans
  for insert with check (auth.uid() = user_id);

drop policy if exists "scans_update_own" on public.scans;
create policy "scans_update_own" on public.scans
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "scans_delete_own" on public.scans;
create policy "scans_delete_own" on public.scans
  for delete using (auth.uid() = user_id);

-- -----------------------------------------------------------------------------
-- 6. REPORTS
-- -----------------------------------------------------------------------------
create table if not exists public.reports (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  scan_id text not null references public.scans(id) on delete cascade,
  farm_id text references public.farms(id) on delete set null,
  field_id text references public.fields(id) on delete set null,
  status text not null default 'pending_backend'
    check (status in ('pending_backend', 'completed', 'failed')),
  summary text,
  assessment jsonb,
  confidence numeric(5, 4) check (confidence is null or (confidence >= 0 and confidence <= 1)),
  uncertainty jsonb,
  recommendations text[] not null default '{}',
  pdf_storage_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_reports_user_id on public.reports(user_id);
create index if not exists idx_reports_scan_id on public.reports(scan_id);
create index if not exists idx_reports_created_at on public.reports(created_at desc);

drop trigger if exists trg_reports_updated_at on public.reports;
create trigger trg_reports_updated_at
  before update on public.reports
  for each row execute function public.handle_updated_at();

alter table public.reports enable row level security;

drop policy if exists "reports_select_own" on public.reports;
create policy "reports_select_own" on public.reports
  for select using (auth.uid() = user_id);

drop policy if exists "reports_insert_own" on public.reports;
create policy "reports_insert_own" on public.reports
  for insert with check (auth.uid() = user_id);

drop policy if exists "reports_update_own" on public.reports;
create policy "reports_update_own" on public.reports
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "reports_delete_own" on public.reports;
create policy "reports_delete_own" on public.reports
  for delete using (auth.uid() = user_id);

-- -----------------------------------------------------------------------------
-- 7. SUPABASE STORAGE BUCKETS & PER-USER RLS POLICIES
-- Path convention: {auth.uid()}/{scan_id}/{filename}
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  (
    'crop-media',
    'crop-media',
    false,
    104857600, -- 100 MB (videos up to 100 MB, images up to 15 MB enforced in app)
    array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'video/mp4', 'video/webm', 'video/quicktime']
  ),
  (
    'reports',
    'reports',
    false,
    26214400, -- 25 MB PDF reports
    array['application/pdf']
  )
on conflict (id) do nothing;

-- crop-media policies (owner-only by first path segment = auth.uid())
drop policy if exists "crop_media_select_own" on storage.objects;
create policy "crop_media_select_own" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'crop-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "crop_media_insert_own" on storage.objects;
create policy "crop_media_insert_own" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'crop-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "crop_media_update_own" on storage.objects;
create policy "crop_media_update_own" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'crop-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "crop_media_delete_own" on storage.objects;
create policy "crop_media_delete_own" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'crop-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- reports policies (owner-only by first path segment = auth.uid())
drop policy if exists "reports_storage_select_own" on storage.objects;
create policy "reports_storage_select_own" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'reports'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "reports_storage_insert_own" on storage.objects;
create policy "reports_storage_insert_own" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'reports'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "reports_storage_delete_own" on storage.objects;
create policy "reports_storage_delete_own" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'reports'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
