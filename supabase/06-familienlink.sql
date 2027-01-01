begin;

create table if not exists familienkonto_intern.fk_family_links (
  token_hash bytea primary key,
  issuer uuid not null references familienkonto.fk_members(id) on delete cascade,
  expires_at timestamptz not null,
  mail_count integer not null default 0,
  last_mail_at timestamptz
);
alter table familienkonto_intern.fk_family_links enable row level security;
revoke all on familienkonto_intern.fk_family_links from public, anon, authenticated, service_role;

create or replace function familienkonto.fk_link_issue() returns text
language plpgsql security definer set search_path = '' as $$
declare
  issuer_id uuid := familienkonto_intern.admin_actor();
  secret text := 'v2-' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not exists (select 1 from familienkonto_intern.fk_family where singleton) then
    raise exception 'Erstelle zuerst deine Familie.';
  end if;
  delete from familienkonto_intern.fk_family_links where expires_at <= now();
  insert into familienkonto_intern.fk_family_links(token_hash, issuer, expires_at)
  values (sha256(convert_to(secret, 'UTF8')), issuer_id, now() + interval '24 hours');
  return secret;
end;
$$;

create or replace function familienkonto.fk_link_mail(token_arg text, email_arg text) returns text
language plpgsql security definer set search_path = '' as $$
declare link familienkonto_intern.fk_family_links%rowtype;
begin
  if token_arg is null or token_arg !~ '^v2-[0-9a-f]{64}$' then return 'invalid'; end if;
  select l.* into link from familienkonto_intern.fk_family_links l
  join familienkonto.fk_members m on m.id = l.issuer and m.active and m.role = 'admin'
  where l.token_hash = sha256(convert_to(token_arg, 'UTF8'))
  for update of l;
  if not found or link.expires_at <= clock_timestamp() then return 'invalid'; end if;
  if link.mail_count >= 6 then return 'exhausted'; end if;
  if link.last_mail_at > clock_timestamp() - interval '60 seconds' then return 'wait'; end if;
  update familienkonto_intern.fk_family_links set
    mail_count = mail_count + 1, last_mail_at = clock_timestamp()
  where token_hash = link.token_hash;
  if exists (select 1 from auth.users u where lower(u.email) = email_arg
    and u.email_confirmed_at is not null and u.is_anonymous is false) then
    return 'email';
  end if;
  return 'invite';
end;
$$;

create or replace function familienkonto.fk_link_accept(token_arg text, name_arg text) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid(); label text := btrim(name_arg);
begin
  if not exists (select 1 from auth.users u where u.id = actor
    and u.email_confirmed_at is not null and u.is_anonymous is false
    and (u.banned_until is null or u.banned_until <= now())) then
    raise exception 'Melde dich zuerst mit deiner bestätigten E-Mail-Adresse an.';
  end if;
  if label is null or char_length(label) not between 1 and 50 or label ~ '[[:cntrl:]]' then
    raise exception 'Gib einen Anzeigenamen mit 1 bis 50 Zeichen ein.';
  end if;
  if token_arg is null or token_arg !~ '^v2-[0-9a-f]{64}$' then
    raise exception 'Der Einladungslink ist ungültig.';
  end if;
  delete from familienkonto_intern.fk_family_links l using familienkonto.fk_members m
  where l.token_hash = sha256(convert_to(token_arg, 'UTF8'))
    and l.expires_at > clock_timestamp() and m.id = l.issuer and m.active and m.role = 'admin';
  if not found then raise exception 'Der Link ist abgelaufen oder wurde bereits verwendet.'; end if;
  insert into familienkonto.fk_members(id, name, role, active) values (actor, label, 'member', true)
  on conflict (id) do nothing;
  if not found then raise exception 'Für dieses Konto gibt es bereits ein Familienprofil. Der Link wurde nicht verbraucht.'; end if;
end;
$$;

revoke all on function familienkonto.fk_link_issue(), familienkonto.fk_link_accept(text,text),
  familienkonto.fk_link_mail(text,text) from public, anon, authenticated, service_role;
grant execute on function familienkonto.fk_link_issue(), familienkonto.fk_link_accept(text,text) to authenticated;
grant usage on schema familienkonto to service_role;
grant execute on function familienkonto.fk_link_mail(text,text) to service_role;
notify pgrst, 'reload schema';
commit;
