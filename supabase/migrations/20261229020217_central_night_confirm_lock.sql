alter table central_private.night_plans add column confirmed_at timestamptz;
create or replace function public.central_night_plan(op text,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 mon text:=payload->>'month'; m date; src jsonb; staff uuid; scope_id text;
 prev central_private.night_plans%rowtype; saved central_private.night_plans%rowtype;
 low numeric; high numeric; existing jsonb; result jsonb;
begin
 if not central_private.admin_current_session() then raise insufficient_privilege;end if;
 if mon is null or mon !~ '^20[0-9]{2}-(0[1-9]|1[012])$' or op is null or op not in ('view','base','month','reset','save','confirm','unlock') then raise exception 'invalid input';end if;
 m:=(mon||'-01')::date;
 if op<>'view' then
  perform pg_advisory_xact_lock(70128417);
  lock table central_private.night_requests in share mode;
 end if;
 select * into saved from central_private.night_plans where month_start=m;
 if saved.confirmed_at is not null and op not in ('view','unlock') then
  return '{"locked":true}'::jsonb;
 end if;
 if op in ('base','month','reset') then
  staff:=(payload->>'id')::uuid;
  perform 1 from central_private.night_staff where id=staff and active for share;
  if not found then raise exception 'unknown staff';end if;
  scope_id:=case when op='base' then 'base' else mon end;
  select jsonb_build_array(min_h,max_h) into existing from central_private.night_rules where staff_id=staff and scope=scope_id;
  if coalesce(existing,'null') is distinct from payload->'expected' then return '{"conflict":true}'::jsonb;end if;
  if op='reset' then delete from central_private.night_rules where staff_id=staff and scope=mon;
  else
   if coalesce(jsonb_typeof(payload->'low'),'') not in ('null','number') or coalesce(jsonb_typeof(payload->'high'),'') not in ('null','number') then raise exception 'invalid limit';end if;
   low:=(payload->>'low')::numeric;high:=(payload->>'high')::numeric;
   insert into central_private.night_rules values(staff,scope_id,low,high)
    on conflict(staff_id,scope) do update set min_h=excluded.min_h,max_h=excluded.max_h;
  end if;
  insert into central_private.admin_audit(actor_id,action,target_table,target_id) values(auth.uid(),'update','night_rules',staff::text||'/'||scope_id);
 end if;
 select * into prev from central_private.night_plans where month_start=(m-interval '1 month')::date;
 select jsonb_build_object('month',mon,'length',extract(day from m+interval '1 month - 1 day'),'people',
 coalesce(jsonb_agg(jsonb_build_object('id',n.id,'name',n.display_name,
  'prefs',r.preferences,'submitted',r.submitted_at,
  'tail',case when prev.grid is null or not exists(select from jsonb_array_elements(prev.source->'people') z where z->>'id'=n.id::text and z->>'submitted' is not null) then null
   when not ((prev.grid->-1) ? n.id::text) then 0 when (prev.grid->-2) ? n.id::text then 2 else 1 end,
  'base',case when b.staff_id is not null then jsonb_build_array(b.min_h,b.max_h) end,
  'override',case when o.staff_id is not null then jsonb_build_array(o.min_h,o.max_h) end,
  'low',case when o.staff_id is not null then o.min_h else b.min_h end,
  'high',case when o.staff_id is not null then o.max_h else b.max_h end
 ) order by n.sort_order,n.id),'[]'::jsonb)) into src
 from central_private.night_staff n
 left join central_private.night_rules b on b.staff_id=n.id and b.scope='base'
 left join central_private.night_rules o on o.staff_id=n.id and o.scope=mon
 left join central_private.night_months a on a.month_start=m
 left join central_private.night_requests r on r.period_id=a.id and r.staff_id=n.id and r.submitted_at is not null
 where n.active;
 if op='save' then
  if src is distinct from payload->'source' or saved.revision is distinct from (payload->>'revision')::uuid then return '{"conflict":true}'::jsonb;end if;
  perform central_private.check_night_plan(src,payload->'grid');
  insert into central_private.night_plans(month_start,source,grid,revision,updated_at,actor) values(m,src,payload->'grid',gen_random_uuid(),clock_timestamp(),auth.uid())
   on conflict(month_start) do update set source=excluded.source,grid=excluded.grid,revision=excluded.revision,updated_at=excluded.updated_at,actor=excluded.actor returning * into saved;
 elsif op in ('confirm','unlock') then
  if saved.month_start is null or saved.revision is distinct from (payload->>'revision')::uuid
     or (op='unlock')<>(saved.confirmed_at is not null) then
   return '{"conflict":true}'::jsonb;
  end if;
  if op='confirm' then
   if src is distinct from saved.source or payload->'ack' is distinct from 'true'::jsonb then
    return '{"conflict":true}'::jsonb;
   end if;
   perform central_private.check_night_plan(src,saved.grid);
  end if;
  update central_private.night_plans
   set confirmed_at=case when op='confirm' then clock_timestamp() end,
       actor=auth.uid(),revision=gen_random_uuid()
   where month_start=m returning * into saved;
  insert into central_private.admin_audit(actor_id,action,target_table,target_id)
   values(auth.uid(),'update','night_plans',mon||'/'||op);
 end if;
 return jsonb_build_object('source',src,'saved',case when saved.month_start is not null then
  jsonb_build_object('source',saved.source,'grid',saved.grid,'revision',saved.revision,'at',saved.updated_at,'confirmed',saved.confirmed_at,'stale',saved.source<>src) end);
end$$;
revoke all on function public.central_night_plan(text,jsonb) from public,anon,authenticated;
grant execute on function public.central_night_plan(text,jsonb) to authenticated;
-- Exercise the same planning logic on temporary, synthetic data only.
create temporary table night_plans (like central_private.night_plans) on commit drop;
alter table pg_temp.night_plans add primary key(month_start);
create temporary table night_months(month_start date,id uuid) on commit drop;
create temporary table night_staff(id uuid,display_name text,active boolean,sort_order int) on commit drop;
create temporary table night_requests(period_id uuid,staff_id uuid,preferences jsonb,submitted_at timestamptz) on commit drop;
create temporary table night_rules(staff_id uuid,scope text,min_h numeric,max_h numeric,primary key(staff_id,scope)) on commit drop;
create temporary table admin_audit(actor_id uuid,action text,target_table text,target_id text) on commit drop;
do $test$
declare
 body text; t uuid:=gen_random_uuid(); pid uuid:=gen_random_uuid(); cfg jsonb:='{"month":"2027-01"}';
 s jsonb; g jsonb; x jsonb; draft jsonb; frozen jsonb; newer jsonb;
begin
 select prosrc into strict body from pg_proc where oid='public.central_night_plan(text,jsonb)'::regprocedure;
 body:=replace(replace(replace(body,'central_private.night_','pg_temp.night_'),'central_private.admin_audit','pg_temp.admin_audit'),'auth.uid()','gen_random_uuid()');
 body:=replace(body,'central_private.admin_current_session()','true');
 execute format('create function pg_temp.mock_plan(op text,payload jsonb) returns jsonb language plpgsql set search_path='''' as %L',body);
 insert into pg_temp.night_staff values(t,'test',true,1);
 insert into pg_temp.night_months values('2027-01-01',pid);
 insert into pg_temp.night_requests values(pid,t,'{"3":"L"}',now());
 s:=pg_temp.mock_plan('view',cfg)->'source';
 select jsonb_agg(jsonb_build_array(null,null,null,case when d=3 then t end,null,null) order by d) into g from generate_series(1,31)d;
 x:=pg_temp.mock_plan('save',cfg||jsonb_build_object('source',s,'grid',g));
 draft:=cfg||jsonb_build_object('revision',x->'saved'->'revision');
 if pg_temp.mock_plan('confirm',draft)->>'conflict' is distinct from 'true' then raise exception 'missing acknowledgement';end if;
 x:=pg_temp.mock_plan('confirm',draft||'{"ack":true}');
 if x->'saved'->>'confirmed' is null then raise exception 'confirm';end if;
 frozen:=cfg||jsonb_build_object('revision',x->'saved'->'revision');
 if pg_temp.mock_plan('save',frozen||jsonb_build_object('source',s,'grid',g))->>'locked' is distinct from 'true' then raise exception 'overwrite';end if;
 if pg_temp.mock_plan('month',frozen)->>'locked' is distinct from 'true' then raise exception 'rules';end if;
 if pg_temp.mock_plan('unlock',draft)->>'conflict' is distinct from 'true' then raise exception 'stale unlock';end if;
 update pg_temp.night_requests set preferences='{}';
 x:=pg_temp.mock_plan('view',cfg);
 if x->'saved'->>'stale' is distinct from 'true' or x->'saved'->'grid' is distinct from g or x->'saved'->'source' is distinct from s then raise exception 'snapshot';end if;
 x:=pg_temp.mock_plan('unlock',frozen);
 if x->'saved'->>'confirmed' is not null or x->'saved'->>'revision' is null then raise exception 'unlock';end if;
 newer:=cfg||jsonb_build_object('revision',x->'saved'->'revision','ack',true);
 if pg_temp.mock_plan('confirm',newer)->>'conflict' is distinct from 'true' then raise exception 'stale confirmation';end if;
 if (select count(*) from pg_temp.admin_audit)<>2 then raise exception 'audit';end if;
end $test$;
drop function pg_temp.mock_plan(text,jsonb);
