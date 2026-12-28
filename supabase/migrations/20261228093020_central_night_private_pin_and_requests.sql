create table central_private.night_invitation (
 singleton boolean primary key default true check(singleton),
 entry_key text not null default encode(extensions.gen_random_bytes(32),'hex')
);
insert into central_private.night_invitation default values;
create table central_private.night_pin (
 staff_id uuid primary key references central_private.night_staff(id),
 pin_hash text not null, failures integer not null default 0, locked_until timestamptz,
 updated_at timestamptz not null default clock_timestamp()
);
create table central_private.night_sessions (
 token_hash bytea primary key, staff_id uuid not null references central_private.night_staff(id),
 pin_version timestamptz not null, expires_at timestamptz not null
);
create table central_private.night_months (
 id uuid primary key default gen_random_uuid(), month_start date not null unique check(extract(day from month_start)=1),
 is_open boolean not null default false
);
create table central_private.night_requests (
 period_id uuid references central_private.night_months(id),staff_id uuid references central_private.night_staff(id),
 preferences jsonb not null,day_notes jsonb not null,notes text not null,
 submitted_at timestamptz,updated_at timestamptz not null,
 primary key(period_id,staff_id)
);
do $$declare t text;
begin
 foreach t in array array['night_invitation','night_pin','night_sessions','night_months','night_requests'] loop
  execute format('alter table central_private.%I enable row level security',t);
  execute format('revoke all on central_private.%I from public,anon,authenticated',t);
 end loop;
end $$;

create function public.central_night_admin(op text, payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare sid uuid; m date; pid uuid; opened boolean;
begin
 if not central_private.admin_current_session() then raise insufficient_privilege; end if;
 if op='pin' then
  sid:=(payload->>'id')::uuid;
  if coalesce(payload->>'digest','') !~ '^[a-f0-9]{64}$' then raise exception 'invalid'; end if;
  perform 1 from central_private.night_staff where id=sid and day_staff_id is null and active for update;
  if not found then raise exception 'not eligible';end if;
  insert into central_private.night_pin(staff_id,pin_hash)
  values(sid,extensions.crypt(payload->>'digest',extensions.gen_salt('bf',12)))
  on conflict(staff_id) do update set pin_hash=excluded.pin_hash,failures=0,locked_until=null,updated_at=clock_timestamp();
  delete from central_private.night_sessions where staff_id=sid;
  insert into central_private.admin_audit(actor_id,action,target_table,target_id) values(auth.uid(),'update','night_pin',sid::text);
  return '{"ok":true}'::jsonb;
 end if;
 if op='invite' then return (select jsonb_build_object('entry',entry_key) from central_private.night_invitation);end if;
 if coalesce(payload->>'month','') !~ '^20[0-9]{2}-(0[1-9]|1[012])$' then raise exception 'invalid month';end if;
 m:=((payload->>'month')||'-01')::date;
 if op in ('open','close') then
  insert into central_private.night_months(month_start,is_open) values(m,op='open')
   on conflict(month_start) do update set is_open=excluded.is_open returning id into pid;
  insert into central_private.admin_audit(actor_id,action,target_table,target_id) values(auth.uid(),'update','night_months',pid::text);
 elsif op<>'view' then raise exception 'invalid operation'; end if;
 select id,is_open into pid,opened from central_private.night_months where month_start=m;
 return jsonb_build_object('open',coalesce(opened,false),'months',(select coalesce(jsonb_agg(month_start order by month_start),'[]') from central_private.night_months where is_open),
 'people',(select coalesce(jsonb_agg(jsonb_build_object('id',n.id,'name',n.display_name,'shared',n.day_staff_id is not null,
 'ready',case when n.day_staff_id is null then p.staff_id is not null else d.staff_id is not null and s.active end,
 'submitted',r.submitted_at,'prefs',case when r.submitted_at is not null then r.preferences end,
 'notes',case when r.submitted_at is not null then r.notes end,'days',case when r.submitted_at is not null then r.day_notes end)
 order by n.sort_order),'[]') from central_private.night_staff n left join central_private.night_pin p on p.staff_id=n.id
 left join public.staff s on s.id=n.day_staff_id left join central_private.staff_pin d on d.staff_id=s.id
 left join central_private.night_requests r on r.staff_id=n.id and r.period_id=pid where n.active));
end $$;
revoke all on function public.central_night_admin(text,jsonb) from public,anon,authenticated;
grant execute on function public.central_night_admin(text,jsonb) to authenticated;

create function public.central_night_staff_api(op text, entry text, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 n central_private.night_staff%rowtype; pin central_private.night_pin%rowtype; p central_private.night_months%rowtype;
 r central_private.night_requests%rowtype; sid uuid; ver timestamptz; good boolean; tok text; h bytea;
 cnt int; lock_end timestamptz; ts timestamptz; days int; pref jsonb; dn jsonb; note text; item record;
begin
 if not exists(select from central_private.night_invitation where entry_key=entry) then raise sqlstate '28000';end if;
 if op='directory' then
  return (select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.display_name) order by a.sort_order),'[]')
    from central_private.night_staff a where a.active and
    (case when a.day_staff_id is null then exists(select from central_private.night_pin b where b.staff_id=a.id)
     else exists(select from public.staff s join central_private.staff_pin d on d.staff_id=s.id where s.id=a.day_staff_id and s.active) end));
 end if;
 if op in ('identity','login') then
  select * into n from central_private.night_staff where active and id=(payload->>'id')::uuid for share;
  if not found then raise sqlstate '28000'; end if;
  if op='identity' then return to_jsonb(coalesce(n.day_staff_id,n.id));end if;
  if payload->>'identity' is distinct from coalesce(n.day_staff_id,n.id)::text or coalesce(payload->>'digest','') !~ '^[0-9a-f]{64}$' then raise sqlstate '28000';end if;
  if n.day_staff_id is not null then
   good:=central_private.verify_staff_pin(n.day_staff_id,payload->>'digest');
   select failed_attempts,locked_until,updated_at into cnt,lock_end,ver from central_private.staff_pin where staff_id=n.day_staff_id;
  else
   select * into pin from central_private.night_pin where staff_id=n.id for update;
   if not found then raise sqlstate '28000';end if;
   ver:=pin.updated_at;lock_end:=pin.locked_until;
   if lock_end is null or lock_end<=clock_timestamp() then
    good:=extensions.crypt(payload->>'digest',pin.pin_hash)=pin.pin_hash;
    cnt:=case when good then 0 when lock_end is not null then 1 else pin.failures+1 end;
    lock_end:=case when cnt>=5 then clock_timestamp()+interval '15 minutes' end;
    update central_private.night_pin set failures=cnt,locked_until=lock_end where staff_id=n.id;
   end if;
  end if;
  if good is not true then
   if lock_end>clock_timestamp() then return jsonb_build_object('status','locked','locked_until',lock_end); end if;
   return jsonb_build_object('status','invalid','remaining',5-cnt);
  end if;
  tok:=encode(extensions.gen_random_bytes(32),'hex');
  delete from central_private.night_sessions where expires_at<=now();
  insert into central_private.night_sessions values(extensions.digest(tok,'sha256'),n.id,ver,now()+interval '2 hours');
  return jsonb_build_object('status','ok','token',tok);
 end if;
 h:=extensions.digest(payload->>'token','sha256');
 if op='logout' then delete from central_private.night_sessions where token_hash=h;return '{}'::jsonb;end if;
 select a.id into sid from central_private.night_sessions z join central_private.night_staff a on a.id=z.staff_id
 left join public.staff s on s.id=a.day_staff_id left join central_private.staff_pin d on d.staff_id=s.id
 left join central_private.night_pin b on b.staff_id=a.id
 where z.token_hash=h and z.expires_at>now() and a.active and
 case when a.day_staff_id is null then z.pin_version=b.updated_at else s.active and z.pin_version=d.updated_at end for share of z;
 if not found then raise sqlstate '28000'; end if;
 if op='periods' then
  return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'month',month_start,'editable',is_open) order by month_start desc),'[]')
  from central_private.night_months a where is_open or exists(select from central_private.night_requests b where b.period_id=a.id and b.staff_id=sid));
 end if;
 if op not in ('read','save') or op is null then raise exception 'invalid';end if;
 select * into p from central_private.night_months where id=(payload->>'period_id')::uuid for share;
 if not found then raise exception '対象月がありません';end if;
 if op='save' then
  if not p.is_open then raise exception '受付を締め切りました';end if;
  days:=extract(day from p.month_start+interval '1 month - 1 day');
  pref:=payload->'preferences';dn:=payload->'day_notes';note:=payload->>'notes';
  if jsonb_typeof(pref) is distinct from 'object' or jsonb_typeof(dn) is distinct from 'object'
    or jsonb_typeof(payload->'submit') is distinct from 'boolean' or note is null or length(note)>1000 then raise exception '入力内容を確認してください';end if;
  for item in select * from jsonb_each(pref) loop
   if item.key !~ '^[1-9][0-9]?$' or item.key::int>days then raise exception '無効な日付';end if;
   if item.value not in ('"E"','"L"','"Y"','"有"') then raise exception '無効な希望区分';end if;
  end loop;
  for item in select * from jsonb_each(dn) loop
   if item.key !~ '^[1-9][0-9]?$' or item.key::int>days or jsonb_typeof(item.value)<>'string' or length(item.value#>>'{}')>300 then raise exception '無効な日付別備考';end if;
  end loop;
  ts:=clock_timestamp();
  insert into central_private.night_requests as old(period_id,staff_id,preferences,day_notes,notes,submitted_at,updated_at)
  select p.id,sid,pref,dn,note,case when (payload->>'submit')::boolean then ts end,ts
  where payload->>'expected_updated_at' is null or exists(select from central_private.night_requests x where x.period_id=p.id and x.staff_id=sid)
  on conflict(period_id,staff_id) do update set preferences=excluded.preferences,day_notes=excluded.day_notes,notes=excluded.notes,
   submitted_at=excluded.submitted_at,updated_at=excluded.updated_at
   where old.updated_at=(payload->>'expected_updated_at')::timestamptz returning * into r;
  if not found then raise exception '別の端末で更新されました。再読み込みしてください';end if;
 else
  select * into r from central_private.night_requests where period_id=p.id and staff_id=sid;
  if not found and not p.is_open then raise exception '対象月がありません';end if;
 end if;
 return jsonb_build_object('month',p.month_start,'editable',p.is_open,'preferences',coalesce(r.preferences,'{}'),'day_notes',coalesce(r.day_notes,'{}'),
 'notes',coalesce(r.notes,''),'submitted_at',r.submitted_at,'updated_at',r.updated_at);
end $$;
revoke all on function public.central_night_staff_api(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.central_night_staff_api(text,text,jsonb) to service_role;
