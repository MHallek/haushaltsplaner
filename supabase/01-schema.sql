-- Familienkonto: ein Haushalt pro Installation. Einmal im SQL Editor ausführen.
begin;
create table public.fk_members (
  id uuid primary key references auth.users(id),
  name text not null check (char_length(trim(name)) between 1 and 50),
  role text not null default 'member' check (role in ('member','admin')),
  active boolean not null default true
);
create table public.fk_series (
  id uuid primary key,
  created_by uuid not null references public.fk_members(id),
  cadence text not null check (cadence in ('month','year')),
  starts_on date not null,
  instances integer not null check (instances between 2 and 24)
);
create table public.fk_posts (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null,
  slot integer not null check (slot between 0 and 23),
  series_id uuid references public.fk_series(id),
  title text not null check (char_length(trim(title)) between 1 and 80),
  payer uuid not null references public.fk_members(id),
  recipient uuid not null references public.fk_members(id),
  created_by uuid not null references public.fk_members(id),
  amount integer not null check (amount between 1 and 99999999),
  due date not null,
  cancelled boolean not null default false,
  unique (created_by, request_id, slot),
  check (payer <> recipient and created_by in (payer, recipient))
);
create index fk_posts_payer on public.fk_posts (payer,due);
create index fk_posts_recipient on public.fk_posts (recipient,due);
create table public.fk_payments (
  id uuid primary key,
  post_id uuid not null references public.fk_posts(id),
  amount integer not null check (amount between 1 and 99999999),
  status text not null default 'pending' check (status in ('pending','confirmed','rejected')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index fk_payments_post on public.fk_payments(post_id);
create unique index fk_only_one_pending on public.fk_payments(post_id) where status='pending';

alter table public.fk_members enable row level security;
alter table public.fk_series enable row level security;
alter table public.fk_posts enable row level security;
alter table public.fk_payments enable row level security;
revoke all on public.fk_members, public.fk_series, public.fk_posts, public.fk_payments from public, anon, authenticated;
grant select on public.fk_members, public.fk_posts, public.fk_payments to authenticated;

create function public.fk_is_active() returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.fk_members m where m.id=auth.uid() and m.active);
$$;
create policy fk_members_read on public.fk_members for select to authenticated using ((select public.fk_is_active()));
create policy fk_posts_read on public.fk_posts for select to authenticated
  using ((select public.fk_is_active()) and (select auth.uid()) in (payer,recipient));
create policy fk_payments_read on public.fk_payments for select to authenticated
  using (exists (select 1 from public.fk_posts p where p.id=post_id));

-- Gemeinsamer Mitglieds-Lock: ein Entzug sperrt dieselbe Zeile wie Schreibvorgänge.
create function public.fk_require_active() returns uuid language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  perform 1 from public.fk_members m where m.id=actor and m.active for share;
  if not found then raise exception 'Kein aktiver Familienzugang.'; end if;
  return actor;
end; $$;

create function public.fk_create(req uuid, title_arg text, payer_arg uuid, recipient_arg uuid,
  amount_arg integer, due_arg date, cadence_arg text, count_arg integer)
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.fk_require_active(); n integer; step interval; batch uuid; existing public.fk_posts%rowtype;
begin
  if req is null or payer_arg is null or recipient_arg is null or actor not in (payer_arg,recipient_arg)
    or payer_arg=recipient_arg or title_arg is null or char_length(trim(title_arg)) not between 1 and 80
    or amount_arg is null or amount_arg not between 1 and 99999999 or due_arg is null
    or due_arg not between date '1900-01-01' and date '2099-12-31' then raise exception 'Ungültiger Posten.'; end if;
  if cadence_arg='once' and count_arg=1 then n:=1; step:=interval '0 months';
  elsif cadence_arg='month' and count_arg between 2 and 24 then n:=count_arg; step:=interval '1 month';
  elsif cadence_arg='year' and count_arg between 2 and 10 then n:=count_arg; step:=interval '1 year';
  else raise exception 'Ungültige Wiederholung.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(actor::text || ':' || req::text,0));
  select * into existing from public.fk_posts where created_by=actor and request_id=req and slot=0;
  if found then
    if existing.title=trim(title_arg) and existing.payer=payer_arg and existing.recipient=recipient_arg
      and existing.amount=amount_arg and existing.due=due_arg
      and ((n=1 and existing.series_id is null) or exists (select 1 from public.fk_series s where s.id=existing.series_id and s.cadence=cadence_arg and s.instances=n)) then return;
    end if;
    raise exception 'Diese Anfrage wurde bereits verwendet.';
  end if;
  perform 1 from public.fk_members m where m.id=case when actor=payer_arg then recipient_arg else payer_arg end and m.active for share;
  if not found then raise exception 'Diese Person hat keinen aktiven Familienzugang.'; end if;
  if n>1 then
    batch:=gen_random_uuid();
    insert into public.fk_series(id,created_by,cadence,starts_on,instances) values(batch,actor,cadence_arg,due_arg,n);
  end if;
  insert into public.fk_posts(request_id,slot,series_id,title,payer,recipient,created_by,amount,due)
  select req,g,batch,trim(title_arg),payer_arg,recipient_arg,actor,amount_arg,(due_arg + g*step)::date
  from pg_catalog.generate_series(0,n-1) as g;
end; $$;

create function public.fk_report(post_arg uuid, req uuid, amount_arg integer)
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.fk_require_active(); item public.fk_posts%rowtype; old public.fk_payments%rowtype; paid bigint;
begin
  select * into item from public.fk_posts p where p.id=post_arg and p.payer=actor for update;
  if not found or item.cancelled then raise exception 'Zahlung kann nicht gemeldet werden.'; end if;
  if req is null or amount_arg is null or amount_arg not between 1 and 99999999 then raise exception 'Ungültiger Betrag.'; end if;
  select * into old from public.fk_payments p where p.id=req and p.post_id=post_arg;
  if found and old.amount=amount_arg then return; end if;
  if found or exists (select 1 from public.fk_payments p where p.post_id=post_arg and p.status='pending') then
    raise exception 'Es gibt bereits eine Meldung. Bitte lade die Übersicht neu.';
  end if;
  select coalesce(sum(p.amount),0) into paid from public.fk_payments p where p.post_id=post_arg and p.status='confirmed';
  if amount_arg>item.amount-paid then raise exception 'Der Betrag ist größer als der offene Rest.'; end if;
  insert into public.fk_payments(id,post_id,amount) values(req,post_arg,amount_arg);
end; $$;

create function public.fk_decide(post_arg uuid, payment_arg uuid, ok boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.fk_require_active(); target text := case when ok then 'confirmed' else 'rejected' end;
begin
  if ok is null then raise exception 'Ungültige Auswahl.'; end if;
  perform 1 from public.fk_posts p where p.id=post_arg and p.recipient=actor and not p.cancelled for update;
  if not found then raise exception 'Nur die empfangende Person darf entscheiden.'; end if;
  update public.fk_payments p set status=target, decided_at=now()
    where p.id=payment_arg and p.post_id=post_arg and p.status='pending';
  if not found and not exists(select 1 from public.fk_payments p where p.id=payment_arg and p.post_id=post_arg and p.status=target) then
    raise exception 'Die Meldung wurde bereits bearbeitet.';
  end if;
end; $$;

create function public.fk_cancel(post_arg uuid) returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.fk_require_active();
begin
  perform 1 from public.fk_posts p where p.id=post_arg and p.created_by=actor for update;
  if not found or exists(select 1 from public.fk_payments p where p.post_id=post_arg and p.status in ('pending','confirmed')) then
    raise exception 'Nur die erstellende Person kann einen Posten ohne offene Meldung oder bestätigte Zahlung stornieren.';
  end if;
  update public.fk_posts set cancelled=true where id=post_arg;
end; $$;

create function public.fk_set_member(target uuid, enabled boolean) returns void language plpgsql security definer set search_path = '' as $$
declare actor uuid := public.fk_require_active();
begin
  if enabled is null or target=actor or not exists(select 1 from public.fk_members where id=actor and role='admin') then
    raise exception 'Nur Familienadmins dürfen den Zugang anderer Mitglieder ändern.';
  end if;
  update public.fk_members set active=enabled where id=target and role='member';
  if not found then raise exception 'Mitglied nicht gefunden oder Admin-Zugang.'; end if;
end; $$;

revoke execute on function public.fk_require_active() from public,anon,authenticated;
revoke execute on function public.fk_is_active(), public.fk_create(uuid,text,uuid,uuid,integer,date,text,integer), public.fk_report(uuid,uuid,integer), public.fk_decide(uuid,uuid,boolean), public.fk_cancel(uuid), public.fk_set_member(uuid,boolean) from public,anon,authenticated;
grant execute on function public.fk_is_active(), public.fk_create(uuid,text,uuid,uuid,integer,date,text,integer), public.fk_report(uuid,uuid,integer), public.fk_decide(uuid,uuid,boolean), public.fk_cancel(uuid), public.fk_set_member(uuid,boolean) to authenticated;
commit;
