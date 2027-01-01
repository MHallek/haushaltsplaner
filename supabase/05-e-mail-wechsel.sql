begin;

create table if not exists familienkonto_intern.fk_email_change (
  actor uuid primary key references auth.users(id) on delete cascade,
  attempt_window timestamptz not null default now(),
  attempts integer not null default 1,
  request_id uuid,
  old_email text,
  new_email text,
  code_hash text,
  expires_at timestamptz,
  guesses integer not null default 0
);
alter table familienkonto_intern.fk_email_change enable row level security;
revoke all on table familienkonto_intern.fk_email_change from public, anon, authenticated, service_role;

create or replace function familienkonto.fk_email_attempt(actor_arg uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  insert into familienkonto_intern.fk_email_change as c (actor) values (actor_arg)
  on conflict (actor) do update set
    attempts = case when c.attempt_window <= now() - interval '15 minutes' then 1 else c.attempts + 1 end,
    attempt_window = case when c.attempt_window <= now() - interval '15 minutes' then now() else c.attempt_window end
  where c.attempts < 5 or c.attempt_window <= now() - interval '15 minutes';
  return found;
end;
$$;

create or replace function familienkonto.fk_email_issue(
  actor_arg uuid, request_arg uuid, old_arg text, new_arg text, hash_arg text
) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update familienkonto_intern.fk_email_change c set
    request_id = request_arg, old_email = old_arg, new_email = new_arg,
    code_hash = hash_arg, expires_at = now() + interval '10 minutes', guesses = 0
  where c.actor = actor_arg
    and exists (select 1 from familienkonto.fk_members m where m.id = actor_arg and m.active)
    and exists (select 1 from auth.users u where u.id = actor_arg and lower(u.email) = old_arg
                and u.email_confirmed_at is not null and u.is_anonymous is false);
  return found;
end;
$$;

create or replace function familienkonto.fk_email_consume(
  actor_arg uuid, request_arg uuid, hash_arg text
) returns text
language plpgsql security definer set search_path = '' as $$
declare pending familienkonto_intern.fk_email_change%rowtype;
begin
  select c.* into pending from familienkonto_intern.fk_email_change c
  where c.actor = actor_arg and c.request_id = request_arg and c.code_hash is not null
    and c.expires_at > clock_timestamp() and c.guesses < 5
    and exists (select 1 from familienkonto.fk_members m where m.id = actor_arg and m.active)
    and exists (select 1 from auth.users u where u.id = actor_arg and lower(u.email) = c.old_email
                and u.email_confirmed_at is not null and u.is_anonymous is false)
  for update;
  if not found then return null; end if;
  update familienkonto_intern.fk_email_change c set
    guesses = c.guesses + 1,
    code_hash = case when pending.code_hash = hash_arg or c.guesses >= 4 then null else c.code_hash end,
    old_email = case when pending.code_hash = hash_arg or c.guesses >= 4 then null else c.old_email end,
    new_email = case when pending.code_hash = hash_arg or c.guesses >= 4 then null else c.new_email end
  where c.actor = actor_arg;
  if pending.code_hash = hash_arg then return pending.new_email; end if;
  return null;
end;
$$;

revoke all on function familienkonto.fk_email_attempt(uuid),
  familienkonto.fk_email_issue(uuid,uuid,text,text,text),
  familienkonto.fk_email_consume(uuid,uuid,text) from public, anon, authenticated;
grant usage on schema familienkonto to service_role;
grant execute on function familienkonto.fk_email_attempt(uuid),
  familienkonto.fk_email_issue(uuid,uuid,text,text,text),
  familienkonto.fk_email_consume(uuid,uuid,text) to service_role;
notify pgrst, 'reload schema';
commit;
