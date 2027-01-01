-- Einmal im Familienkonto-Projekt nach 03-einladungen.sql ausführen.
-- Bestehende Mitgliedschaften und Zahlungsdaten werden nicht geändert.
begin;
create table if not exists familienkonto_intern.fk_family (
  singleton boolean primary key default true check (singleton),
  name text not null check (char_length(name) between 1 and 60 and name !~ '[[:cntrl:]]')
);
alter table familienkonto_intern.fk_family enable row level security;
revoke all on table familienkonto_intern.fk_family from public, anon, authenticated;

create or replace function familienkonto_intern.family_name() returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select familienkonto.fk_is_active()) then
    raise exception 'Kein aktiver Familienzugang.';
  end if;
  return (select f.name from familienkonto_intern.fk_family f where f.singleton);
end;
$$;

create or replace function familienkonto_intern.create_family(name_arg text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := familienkonto.fk_require_active(); label text := btrim(name_arg);
begin
  if not exists (select 1 from familienkonto.fk_members m join auth.users u on u.id=m.id
                 where m.id=actor and m.role='admin' and u.is_anonymous is false and u.email_confirmed_at is not null) then
    raise exception 'Nur Familienadmins dürfen eine Familie erstellen.';
  end if;
  if label is null or char_length(label) not between 1 and 60 or label ~ '[[:cntrl:]]' then
    raise exception 'Gib einen Familiennamen mit 1 bis 60 Zeichen ein.';
  end if;
  insert into familienkonto_intern.fk_family(singleton, name) values (true, label)
  on conflict (singleton) do nothing;
  if not found then raise exception 'Die Familie wurde bereits eingerichtet. Lade die Seite neu.'; end if;
end;
$$;

create or replace function familienkonto.fk_family_name() returns text
language sql stable security invoker set search_path = '' as $$ select familienkonto_intern.family_name(); $$;
create or replace function familienkonto.fk_create_family(name_arg text) returns void
language sql security invoker set search_path = '' as $$ select familienkonto_intern.create_family(name_arg); $$;

-- Dieselben Rollen wie bisher. Nur neue Links setzen die Einrichtung voraus;
-- die Einlösung früherer gültiger Links bleibt unverändert.
create or replace function familienkonto_intern.admin_actor() returns uuid
language plpgsql security definer set search_path = '' as $$
declare actor uuid := familienkonto.fk_require_active();
begin
  if not exists (
    select 1 from familienkonto.fk_members m
    join auth.users u on u.id = m.id
    where m.id = actor and m.role = 'admin' and u.is_anonymous is false
  ) then raise exception 'Nur Familienadmins dürfen diese Aktion ausführen.'; end if;
  if not exists (select 1 from familienkonto_intern.fk_family f where f.singleton) then
    raise exception 'Erstelle zuerst deine Familie.';
  end if;
  return actor;
end;
$$;

revoke all on function familienkonto_intern.family_name(), familienkonto_intern.create_family(text), familienkonto_intern.admin_actor() from public, anon, authenticated;
revoke all on function familienkonto.fk_family_name(), familienkonto.fk_create_family(text) from public, anon, authenticated;
grant execute on function familienkonto_intern.family_name(), familienkonto_intern.create_family(text) to authenticated;
grant execute on function familienkonto.fk_family_name(), familienkonto.fk_create_family(text) to authenticated;
notify pgrst, 'reload schema';
commit;
