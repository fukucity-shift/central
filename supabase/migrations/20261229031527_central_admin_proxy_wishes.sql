-- Resolve the two existing flexible part-time exceptions without publishing personnel IDs.
do $init$
declare ids uuid[];
begin
 select array_agg(m[1]::uuid) into ids from pg_proc p,
 lateral regexp_matches(split_part(split_part(prosrc,'''flexible_part''',2),'''work_pattern''',1),'([0-9a-f-]{36})','g') m
 where proname='read_day_submission' and pronamespace='central_private'::regnamespace;
 if cardinality(ids) is distinct from 2 then raise exception 'review flexible part eligibility';end if;
 execute format('create function central_private.proxy_flexible(sid uuid) returns boolean language sql immutable set search_path='''' as %L',
  format('select sid=any(%L::uuid[])',ids));
end $init$;
revoke all on function central_private.proxy_flexible(uuid) from public,anon,authenticated;

create function public.central_admin_wish(kind text, op text, payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 sid uuid; pid uuid; mon date; person text; pattern text; flexible boolean:=false; blank boolean:=false;
 locked boolean; opened boolean; stamp timestamptz; rec jsonb; meta jsonb; pref jsonb; dn jsonb; note text;
 k text; v jsonb; n int; submitting boolean;
begin
 if not central_private.admin_current_session() then raise insufficient_privilege; end if;
 if kind is null or kind not in ('day','night') or op is null or op not in ('read','save')
 or coalesce(payload->>'month','') !~ '^20[0-9]{2}-(0[1-9]|1[012])$' then raise exception 'invalid input';end if;
 sid:=(payload->>'staff')::uuid;
 mon:=((payload->>'month')||'-01')::date;
 if kind='day' then
  select s.display_name,c.settings->>'role',c.blank_means_available into person,pattern,blank
   from public.staff s join public.staff_shift_settings c on c.staff_id=s.id and c.shift_kind='day'
   where s.id=sid and s.active for update of s for share of c;
  if not found then return '{"error":"職員情報が変更されました。再読み込みしてください。"}';end if;
  flexible:=pattern='part' and central_private.proxy_flexible(sid);
  select id,is_open and coalesce(clock_timestamp()<central_private.day_deadline_for(sid,submission_deadline),true)
   into pid,opened from public.shift_periods where month_start=mon and shift_kind='day' for share;
  select roster_data->>'status' is distinct from 'draft' into locked from public.shift_rosters where period_id=pid for share;
  select jsonb_build_object('preferences',preferences,'day_notes',monthly_settings->'day_notes','notes',notes,
   'updated_at',updated_at,'submitted_at',submitted_at) into rec from public.shift_submissions where period_id=pid and staff_id=sid for update;
 else
  if op='save' then perform pg_advisory_xact_lock(70128417);end if;
  select display_name into person from central_private.night_staff where id=sid and active for share;
  if not found then return '{"error":"夜勤の対象職員ではありません。"}';end if;
  pattern:='night';
  select id,is_open into pid,opened from central_private.night_months where month_start=mon for share;
  select confirmed_at is not null into locked from central_private.night_plans where month_start=mon for share;
  select jsonb_build_object('preferences',preferences,'day_notes',day_notes,'notes',notes,
   'updated_at',updated_at,'submitted_at',submitted_at) into rec from central_private.night_requests where period_id=pid and staff_id=sid for update;
 end if;
 if pid is null then return '{"error":"対象月が未登録です。受付月を確認してください。"}';end if;
 if locked then return '{"error":"勤務表は確定済みです。代理入力はできません。"}';end if;
 meta:=jsonb_build_object('name',person,'role',pattern,'flexible',flexible,'blank',blank,'month',mon,'period',pid,'staff',sid,'kind',kind);
 if op='read' then return jsonb_build_object('info',meta,'open',opened,'record',rec);end if;
 if meta is distinct from payload->'info' or (rec->>'updated_at')::timestamptz is distinct from (payload->>'expected')::timestamptz then
  return '{"error":"職員情報または希望が更新されました。閉じてから最新の内容を開き直してください。"}';
 end if;
 if rec is not null and payload->'overwrite' is distinct from 'true'::jsonb then return '{"error":"上書き確認が必要です。"}';end if;
 pref:=payload->'preferences';dn:=payload->'day_notes';note:=payload->>'notes';
 if jsonb_typeof(pref) is distinct from 'object' or jsonb_typeof(dn) is distinct from 'object'
 or jsonb_typeof(payload->'submit') is distinct from 'boolean' or jsonb_typeof(payload->'notes') is distinct from 'string'
 or length(note)>(case when kind='night' then 1000 else 4000 end) then raise exception 'invalid input';end if;
 submitting:=(payload->>'submit')::boolean;
 n:=extract(day from mon+interval '1 month - 1 day');
 for k,v in select * from jsonb_each(pref) loop
  if k !~ '^[1-9][0-9]?$' or k::int>n or jsonb_typeof(v)<>'string' then raise exception 'invalid day';end if;
  if not coalesce(v='"有"' or (kind='night' and v in ('"E"','"L"','"Y"')) or
   (kind='day' and ((v='"休"' and not flexible) or (v='"Y"' and flexible) or
   (v in ('"E"','"L"') and pattern in ('employee','part','deputy')) or
   (v='"N"' and pattern in ('employee','deputy')) or (v='"X"' and pattern='deputy'))),false)
   and v is distinct from rec->'preferences'->k then return '{"error":"勤務条件に合わない希望区分です。"}';end if;
 end loop;
 for k,v in select * from jsonb_each(dn) loop
  if k !~ '^[1-9][0-9]?$' or k::int>n or jsonb_typeof(v)<>'string' or length(v#>>'{}')>(case when kind='night' then 300 else 500 end)
   then raise exception 'invalid note';end if;
 end loop;
 stamp:=clock_timestamp();
 if kind='day' then
  insert into public.shift_submissions as prior(period_id,staff_id,shift_kind,preferences,monthly_settings,notes,submitted_at,updated_at)
  values(pid,sid,'day',pref,jsonb_build_object('day_notes',dn),note,case when submitting then stamp end,stamp)
  on conflict(period_id,staff_id) do update set preferences=excluded.preferences,
   monthly_settings=coalesce(prior.monthly_settings,'{}')||excluded.monthly_settings,notes=excluded.notes,
   submitted_at=excluded.submitted_at,updated_at=excluded.updated_at where prior.updated_at=(payload->>'expected')::timestamptz;
 else
  insert into central_private.night_requests as prior(period_id,staff_id,preferences,day_notes,notes,submitted_at,updated_at)
  values(pid,sid,pref,dn,note,case when submitting then stamp end,stamp)
  on conflict(period_id,staff_id) do update set preferences=excluded.preferences,day_notes=excluded.day_notes,notes=excluded.notes,
   submitted_at=excluded.submitted_at,updated_at=excluded.updated_at where prior.updated_at=(payload->>'expected')::timestamptz;
 end if;
 if not found then return '{"error":"別の端末から更新されました。開き直してください。"}';end if;
 insert into central_private.admin_audit(actor_id,action,target_table,target_id)
 values(auth.uid(),'update',kind||'_proxy',pid::text||'/'||sid::text||case when submitting then '/submit' else '/draft' end);
 return '{"ok":true}'::jsonb;
end $$;
revoke all on function public.central_admin_wish(text,text,jsonb) from public,anon;
grant execute on function public.central_admin_wish(text,text,jsonb) to authenticated;
-- Transaction-local fixtures, separate from staff and roster data.
create temporary table staff(id uuid,display_name text,active boolean) on commit drop;
create temporary table staff_shift_settings(staff_id uuid,settings jsonb,shift_kind text,blank_means_available boolean) on commit drop;
create temporary table shift_periods(id uuid,is_open boolean,submission_deadline timestamptz,month_start date,shift_kind text) on commit drop;
create temporary table shift_rosters(period_id uuid,roster_data jsonb) on commit drop;
create temporary table shift_submissions(period_id uuid,staff_id uuid,shift_kind text,preferences jsonb,monthly_settings jsonb,notes text,submitted_at timestamptz,updated_at timestamptz,primary key(period_id,staff_id)) on commit drop;
create temporary table night_staff(id uuid,display_name text,active boolean) on commit drop;
create temporary table night_months(id uuid,is_open boolean,month_start date) on commit drop;
create temporary table night_plans(month_start date,confirmed_at timestamptz) on commit drop;
create temporary table night_requests(period_id uuid,staff_id uuid,preferences jsonb,day_notes jsonb,notes text,submitted_at timestamptz,updated_at timestamptz,primary key(period_id,staff_id)) on commit drop;
create temporary table admin_audit(actor_id uuid,action text,target_table text,target_id text) on commit drop;
do $check$
declare
 body text; t uuid:=gen_random_uuid(); pid uuid:=gen_random_uuid(); args jsonb; r jsonb; a jsonb; shift text;
begin
 select prosrc into strict body from pg_proc where oid='public.central_admin_wish(text,text,jsonb)'::regprocedure;
 body:=replace(replace(replace(body,'public.','pg_temp.'),'central_private.night_','pg_temp.night_'),'central_private.admin_audit','pg_temp.admin_audit');
 body:=replace(replace(body,'central_private.admin_current_session()','true'),'auth.uid()','gen_random_uuid()');
 execute format('create function pg_temp.proxy_test(kind text,op text,payload jsonb) returns jsonb language plpgsql set search_path='''' as %L',body);
 insert into pg_temp.staff values(t,'test',true);
 insert into pg_temp.staff_shift_settings values(t,'{"role":"employee"}','day',true);
 insert into pg_temp.shift_periods values(pid,false,now()-interval '1 day','2028-02-01','day');
 insert into pg_temp.night_staff values(t,'test',true);
 insert into pg_temp.night_months values(pid,false,'2028-02-01');
 args:=jsonb_build_object('month','2028-02','staff',t);
 foreach shift in array array['day','night'] loop
  r:=pg_temp.proxy_test(shift,'read',args);
  if r->>'open' is distinct from 'false' or r->>'record' is not null then raise exception 'closed read';end if;
  a:=args||jsonb_build_object('info',r->'info')||'{"submit":false,"notes":"test","preferences":{"29":"L","1":"有"},"day_notes":{"1":"test"}}';
  if pg_temp.proxy_test(shift,'save',a||'{"preferences":{"1":"X"}}')->>'error' is null then raise exception 'role';end if;
  if pg_temp.proxy_test(shift,'save',a)->>'ok' is distinct from 'true' then raise exception 'draft';end if;
  if pg_temp.proxy_test(shift,'save',a||'{"overwrite":true}')->>'error' is null then raise exception 'stale';end if;
  r:=pg_temp.proxy_test(shift,'read',args)->'record';
  if r->>'submitted_at' is not null or r->'day_notes'->>'1' is distinct from 'test' then raise exception 'note';end if;
  a:=a||jsonb_build_object('expected',r->'updated_at','submit',true);
  if pg_temp.proxy_test(shift,'save',a)->>'error' is null then raise exception 'ack';end if;
  a:=a||'{"overwrite":true}';
  if pg_temp.proxy_test(shift,'save',a)->>'ok' is distinct from 'true' then raise exception 'submit';end if;
  r:=pg_temp.proxy_test(shift,'read',args)->'record';
  if r->>'submitted_at' is null or r->'preferences'->>'29' is distinct from 'L' then raise exception 'saved';end if;
  a:=a||jsonb_build_object('expected',r->'updated_at');
  if shift='day' then insert into pg_temp.shift_rosters values(pid,'{"status":"final"}');
  else insert into pg_temp.night_plans values('2028-02-01',now());end if;
  if pg_temp.proxy_test(shift,'save',a)->>'error' is distinct from '勤務表は確定済みです。代理入力はできません。' then raise exception 'lock';end if;
 end loop;
 if (select count(*) from pg_temp.admin_audit)<>4 then raise exception 'audit';end if;
end $check$;
drop function pg_temp.proxy_test(text,text,jsonb);
