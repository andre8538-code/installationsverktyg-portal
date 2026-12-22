-- Migration 010 — kopia av intyget till leverantören av anläggningen.
-- Funktionen är avstängd tills en leverantör läggs in med aktiv = true.
-- Adresserna ligger här i databasen och inte i repot, som är publikt.

create table if not exists public.leverantorer (
  fabrikat    text primary key,          -- samma nyckel som i anlaggningar.js, t.ex. 'baga'
  namn        text not null,
  epost       text not null check (epost ~ '^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$'),
  aktiv       boolean not null default false,
  created_at  timestamptz not null default now()
);

create table if not exists public.utskick (
  id              uuid primary key default gen_random_uuid(),
  certificate_id  uuid not null references public.certificates(id) on delete cascade,
  org_id          uuid not null references public.organizations(id) on delete cascade,
  created_by      uuid references public.profiles(id) on delete set null,
  fabrikat        text not null,
  mottagare       text not null,
  epost           text not null,
  forsok          int not null check (forsok between 1 and 3),
  status          text not null default 'koad'
                  check (status in ('koad','skickat','forsenat','levererat','misslyckat')),
  resend_id       text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- Två tryck samtidigt får samma försöksnummer, och då stoppas det andra
  unique (certificate_id, fabrikat, forsok)
);
create index if not exists idx_utskick_org on public.utskick(org_id, created_at);

drop trigger if exists trg_utskick_updated_at on public.utskick;
create trigger trg_utskick_updated_at before update on public.utskick
  for each row execute function public.set_updated_at();

alter table public.leverantorer enable row level security;
alter table public.utskick enable row level security;

-- Appen får bara läsa. All skrivning sker i edge-funktionerna med service role.
revoke all on public.leverantorer, public.utskick from anon, authenticated;
grant select on public.leverantorer, public.utskick to authenticated;
grant select, insert, update, delete on public.leverantorer, public.utskick to service_role;

drop policy if exists "leverantorer_select" on public.leverantorer;
create policy "leverantorer_select" on public.leverantorer
  for select to authenticated using (aktiv);

drop policy if exists "utskick_select" on public.utskick;
create policy "utskick_select" on public.utskick
  for select to authenticated using (public.is_global_admin() or org_id = public.my_org_id());

-- Slå på en leverantör (körs för hand när avtal och adress är klara):
--   insert into public.leverantorer (fabrikat, namn, epost, aktiv)
--   values ('baga', 'Kingspan BAGA', '<adress>', true);
