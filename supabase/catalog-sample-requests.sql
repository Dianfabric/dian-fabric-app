-- Sample (swatch) requests from the no-login landing page /sample.
-- Run once in the Supabase SQL Editor of the project that holds catalog_customers.
--
-- Access model
-- - RLS is enabled with NO policies: anon/authenticated clients cannot select/insert/update the table.
-- - New requests go through submit_catalog_sample_request() (SECURITY DEFINER, insert-only, validates input),
--   called by /api/sample-requests with the public anon key. This keeps the form working even when the
--   server service key is missing or rotated.
-- - The admin pages read/update through the service key (requireCatalogAdmin), same as catalog_customers.

create table if not exists public.catalog_sample_requests (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'new',
  name text not null,
  phone text not null,
  email text,
  company_name text,
  business_type text,
  address text not null,
  address_detail text,
  fabrics jsonb not null default '[]'::jsonb,
  extra_fabrics text,
  message text,
  privacy_agreed_at timestamptz not null,
  utm_source text,
  utm_campaign text,
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint catalog_sample_requests_status_check check (status in ('new', 'shipped', 'cancelled')),
  constraint catalog_sample_requests_name_len check (char_length(name) between 1 and 50),
  constraint catalog_sample_requests_phone_fmt check (phone ~ '^0[0-9]{8,10}$'),
  constraint catalog_sample_requests_email_len check (email is null or char_length(email) <= 100),
  constraint catalog_sample_requests_company_len check (company_name is null or char_length(company_name) <= 80),
  constraint catalog_sample_requests_business_len check (business_type is null or char_length(business_type) <= 40),
  constraint catalog_sample_requests_address_len check (char_length(address) between 1 and 200),
  constraint catalog_sample_requests_detail_len check (address_detail is null or char_length(address_detail) <= 100),
  constraint catalog_sample_requests_message_len check (message is null or char_length(message) <= 1000),
  constraint catalog_sample_requests_extra_len check (extra_fabrics is null or char_length(extra_fabrics) <= 500),
  constraint catalog_sample_requests_note_len check (admin_note is null or char_length(admin_note) <= 2000),
  constraint catalog_sample_requests_fabrics_array check (
    jsonb_typeof(fabrics) = 'array' and jsonb_array_length(fabrics) <= 10 and char_length(fabrics::text) <= 4000
  ),
  constraint catalog_sample_requests_has_fabric check (jsonb_array_length(fabrics) > 0 or extra_fabrics is not null)
);

create index if not exists catalog_sample_requests_created_at_idx
  on public.catalog_sample_requests (created_at desc);

create index if not exists catalog_sample_requests_status_idx
  on public.catalog_sample_requests (status, created_at desc);

create index if not exists catalog_sample_requests_phone_idx
  on public.catalog_sample_requests (phone, created_at desc);

create or replace function public.set_catalog_sample_requests_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_catalog_sample_requests_updated_at on public.catalog_sample_requests;
create trigger set_catalog_sample_requests_updated_at
before update on public.catalog_sample_requests
for each row
execute function public.set_catalog_sample_requests_updated_at();

alter table public.catalog_sample_requests enable row level security;

-- Insert-only entry point for the public form.
-- Returns {"ok": true, "id": ...} or {"ok": false, "code": "privacy" | "phone" | "fabrics" | "duplicate"}.
create or replace function public.submit_catalog_sample_request(
  p_name text,
  p_phone text,
  p_email text,
  p_company_name text,
  p_business_type text,
  p_address text,
  p_address_detail text,
  p_fabrics jsonb,
  p_extra_fabrics text,
  p_message text,
  p_privacy_agreed boolean,
  p_utm_source text,
  p_utm_campaign text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
  v_fabrics jsonb := coalesce(p_fabrics, '[]'::jsonb);
  v_extra text := nullif(btrim(coalesce(p_extra_fabrics, '')), '');
  v_id uuid;
begin
  if not coalesce(p_privacy_agreed, false) then
    return jsonb_build_object('ok', false, 'code', 'privacy');
  end if;
  if v_phone !~ '^0[0-9]{8,10}$' then
    return jsonb_build_object('ok', false, 'code', 'phone');
  end if;
  if jsonb_typeof(v_fabrics) <> 'array' or (jsonb_array_length(v_fabrics) = 0 and v_extra is null) then
    return jsonb_build_object('ok', false, 'code', 'fabrics');
  end if;
  if exists (
    select 1 from public.catalog_sample_requests
    where phone = v_phone and created_at > now() - interval '10 minutes'
  ) then
    return jsonb_build_object('ok', false, 'code', 'duplicate');
  end if;

  insert into public.catalog_sample_requests (
    name, phone, email, company_name, business_type, address, address_detail,
    fabrics, extra_fabrics, message, privacy_agreed_at, utm_source, utm_campaign
  ) values (
    btrim(p_name),
    v_phone,
    nullif(btrim(coalesce(p_email, '')), ''),
    nullif(btrim(coalesce(p_company_name, '')), ''),
    nullif(btrim(coalesce(p_business_type, '')), ''),
    btrim(p_address),
    nullif(btrim(coalesce(p_address_detail, '')), ''),
    v_fabrics,
    v_extra,
    nullif(btrim(coalesce(p_message, '')), ''),
    now(),
    nullif(left(btrim(coalesce(p_utm_source, '')), 100), ''),
    nullif(left(btrim(coalesce(p_utm_campaign, '')), 100), '')
  )
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

revoke all on function public.submit_catalog_sample_request(text, text, text, text, text, text, text, jsonb, text, text, boolean, text, text) from public;
grant execute on function public.submit_catalog_sample_request(text, text, text, text, text, text, text, jsonb, text, text, boolean, text, text) to anon, authenticated, service_role;

comment on table public.catalog_sample_requests is 'No-login sample requests from /sample (Instagram landing). Insert via submit_catalog_sample_request(); read/update via service key only.';
comment on column public.catalog_sample_requests.phone is 'Digits only, e.g. 01012345678.';
comment on column public.catalog_sample_requests.fabrics is 'Snapshot of requested catalog fabrics: [{id, name, color_code}] (max 10).';
comment on column public.catalog_sample_requests.extra_fabrics is 'Free text: other fabrics the customer typed (name / color number).';
comment on column public.catalog_sample_requests.status is 'new = 접수, shipped = 발송완료, cancelled = 취소';

notify pgrst, 'reload schema';
