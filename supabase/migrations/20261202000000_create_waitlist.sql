-- Lista de espera de TrotApp
create table public.waitlist (
  id bigint generated always as identity primary key,
  email text not null check (char_length(email) <= 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  source text default 'landing' check (char_length(source) <= 50),
  created_at timestamptz not null default now()
);

create unique index waitlist_email_unique on public.waitlist (lower(email));

alter table public.waitlist enable row level security;

-- El público (anon) solo puede insertar; nadie puede leer, editar ni borrar desde el navegador.
create policy "Cualquiera puede unirse a la lista de espera"
  on public.waitlist for insert
  to anon, authenticated
  with check (true);

revoke all on public.waitlist from anon, authenticated;
grant insert (email, source) on public.waitlist to anon, authenticated;
