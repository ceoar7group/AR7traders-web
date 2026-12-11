-- AR7 Traders — Left-hand-drive (LHD) stock, imported from China
-- Run AFTER schema.sql (and after machinery.sql is fine — this is independent).
--
-- WHY A THIRD TABLE
-- site_listings is the RHD Japanese shop window and machinery holds equipment.
-- An LHD car imported from a Chinese source has different fields (steering is
-- fixed LHD, there is no Japanese grade, the photo rule is different) and a
-- different public route (/left-hand-drive). Forcing it into site_listings
-- would mean every LHD row carries null in half the car columns and the
-- watermark rule could not be enforced per row.
--
-- RLS is ON with NO browser policies, exactly like machinery.sql: the public
-- page and every write go through the Vercel functions using the service role.
-- The public read is /api/site-content?lhd=public — a public GET.
--
-- SOURCE ANONYMITY IS ENFORCED IN CODE, NOT HERE
-- This table deliberately keeps `source` and `source_url` for dedupe and
-- audit. They are never published: api/_lhd.js exports toPublicLhd(), which
-- rebuilds the public payload field by field, and imported photographs are
-- copied into our own storage bucket at import time so not even an image URL
-- can name the supplier. Do not "helpfully" select * into an API response.
--
-- WATERMARKS
-- The owner's rule (2026-11-25) is that a listing whose photographs carry a
-- marketplace watermark is not imported at all. The scraper rejects them
-- before they reach this table, and photos_rejected is kept so the desk can
-- show why a car did not arrive.

create table if not exists public.lhd_cars (
  id                 bigserial primary key,
  ref                text unique,                 -- AR7-LHD-0001, assigned on insert
  title              text,
  brand              text,
  model              text,
  year               int,
  km                 int,
  fuel               text,
  body               text,
  transmission       text,
  engine             text,
  steering           text not null default 'LHD',
  price_usd          numeric,                     -- published FOB price (marked up)
  source_price_usd   numeric,                     -- internal only
  images             jsonb not null default '[]'::jsonb,   -- our bucket URLs only
  photos_rejected    int  not null default 0,
  photos_mirrored    int  not null default 0,
  photos_failed      int  not null default 0,
  summary            text,
  location           text default 'China',
  status             text default 'Available',
  published          boolean not null default true,
  -- Internal provenance. Never published; see the header.
  source             text,
  source_url         text,
  source_last_seen_at timestamptz,
  added_by           text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

comment on table  public.lhd_cars is 'Left-hand-drive cars sourced from China; public route /left-hand-drive. Source columns are internal and must never be published.';
comment on column public.lhd_cars.source_url is 'Internal dedupe/audit only. toPublicLhd() never emits this.';
comment on column public.lhd_cars.images is 'URLs in the lhd-photos bucket. Supplier-hosted URLs are rejected by toPublicLhd().';

create index if not exists lhd_cars_published_price_idx on public.lhd_cars (published, price_usd);
create index if not exists lhd_cars_source_url_idx on public.lhd_cars (source_url);
create unique index if not exists lhd_cars_brand_model_year_uidx
  on public.lhd_cars (lower(brand), lower(model), year)
  where brand is not null and model is not null and year is not null;

-- updated_at maintenance
create or replace function public.lhd_cars_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists lhd_cars_touch on public.lhd_cars;
create trigger lhd_cars_touch before update on public.lhd_cars
  for each row execute function public.lhd_cars_touch();

-- Reference assignment: AR7-LHD-#### from the serial, set once.
create or replace function public.lhd_cars_assign_ref()
returns trigger language plpgsql as $$
begin
  if new.ref is null then
    new.ref := 'AR7-LHD-' || lpad(new.id::text, 4, '0');
  end if;
  return new;
end $$;

drop trigger if exists lhd_cars_assign_ref on public.lhd_cars;
create trigger lhd_cars_assign_ref after insert on public.lhd_cars
  for each row execute function public.lhd_cars_assign_ref();

alter table public.lhd_cars enable row level security;
-- No policies on purpose: browser clients cannot read or write this table.
revoke all on public.lhd_cars from anon, authenticated;
grant all on public.lhd_cars to service_role;
grant usage, select on sequence public.lhd_cars_id_seq to service_role;

insert into storage.buckets (id, name, public)
values ('lhd-photos', 'lhd-photos', true)
on conflict (id) do nothing;

-- Desk settings (all optional; the code has safe defaults).
insert into public.site_settings (key, value) values
  ('lhd_scraper_source',    'bymotorcar'),  -- bymotorcar | madeinchina
  ('lhd_scraper_sort',      'price_asc'),   -- cheapest first
  ('lhd_scraper_batch',     '8'),
  ('lhd_max_pages',         '2'),
  ('lhd_min_photos',        '3'),
  ('lhd_scraper_markup',    '0.12'),
  ('lhd_scraper_max_price', '')
on conflict (key) do nothing;

-- Verify after running:
--   select count(*) from public.lhd_cars;
--   select id, name, public from storage.buckets where id = 'lhd-photos';
--   select key, value from public.site_settings where key like 'lhd%';
