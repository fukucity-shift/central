create function central_private.check_night_plan(src jsonb, grid jsonb) returns void
language plpgsql set search_path='' as $$
declare
 n int:=(src->>'length')::int;
 d int; k int; rowdata jsonb; sid text; p jsonb; wish text;
 people jsonb; worked jsonb:='{}'; streak jsonb:='{}'; seen jsonb; before_day jsonb:='{}';
 span int; hrs int;
begin
 if jsonb_typeof(grid) is distinct from 'array' or jsonb_array_length(grid)<>n then raise exception 'invalid month';end if;
 select jsonb_object_agg(x->>'id',x) into people from jsonb_array_elements(src->'people') x;
 for d in 1..n loop
  rowdata:=grid->(d-1);seen:='{}';
  if jsonb_typeof(rowdata)<>'array' or jsonb_array_length(rowdata)<>6 then raise exception 'invalid slots';end if;
  for k in 0..5 loop
   sid:=rowdata->>k;
   if sid is null then continue;end if;
   p:=people->sid;
   wish:=p->'prefs'->>(d::text);
   if wish is null or wish not in ('Y',case when k%2=0 then 'E' else 'L' end) or seen ? sid then raise exception 'invalid assignment';end if;
   span:=1+case when d=1 then coalesce((p->>'tail')::int,0) when before_day ? sid then (streak->>sid)::int else 0 end;
   hrs:=coalesce((worked->>sid)::int,0)+case when k%2=0 then 8 else 6 end;
   if span>2 or hrs>(p->>'high')::numeric then raise exception 'limit exceeded';end if;
   seen:=seen||jsonb_build_object(sid,true);streak:=streak||jsonb_build_object(sid,span);worked:=worked||jsonb_build_object(sid,hrs);
  end loop;
  before_day:=seen;
 end loop;
 if worked='{}'::jsonb then raise exception 'empty schedule';end if;
end$$;
revoke all on function central_private.check_night_plan(jsonb,jsonb) from public,anon,authenticated;
create table central_private.night_rules(
 staff_id uuid references central_private.night_staff(id),
 scope text not null check(scope='base' or scope~'^20[0-9]{2}-(0[1-9]|1[012])$'),
 min_h numeric check(min_h>=0),max_h numeric check(max_h>=0),
 primary key(staff_id,scope),check(min_h<=max_h)
);
create table central_private.night_plans(
 month_start date primary key references central_private.night_months(month_start),
 source jsonb not null, grid jsonb not null, revision uuid not null, updated_at timestamptz not null, actor uuid not null
);
alter table central_private.night_rules enable row level security;
alter table central_private.night_plans enable row level security;
revoke all on central_private.night_rules,central_private.night_plans from public,anon,authenticated;

create function public.central_night_plan(op text,payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 mon text:=payload->>'month'; m date; src jsonb; staff uuid; scope_id text;
 prev central_private.night_plans%rowtype; saved central_private.night_plans%rowtype;
 low numeric; high numeric; existing jsonb; result jsonb;
begin
 if not central_private.admin_current_session() then raise insufficient_privilege;end if;
 if mon is null or mon !~ '^20[0-9]{2}-(0[1-9]|1[012])$' or op is null or op not in ('view','base','month','reset','save') then raise exception 'invalid input';end if;
 m:=(mon||'-01')::date;
 if op<>'view' then
  perform pg_advisory_xact_lock(70128417);
  lock table central_private.night_requests in share mode;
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
 select * into saved from central_private.night_plans where month_start=m;
 select jsonb_build_object('length',extract(day from m+interval '1 month - 1 day'),'people',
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
  insert into central_private.night_plans values(m,src,payload->'grid',gen_random_uuid(),clock_timestamp(),auth.uid())
   on conflict(month_start) do update set source=excluded.source,grid=excluded.grid,revision=excluded.revision,updated_at=excluded.updated_at,actor=excluded.actor returning * into saved;
 end if;
 return jsonb_build_object('source',src,'saved',case when saved.month_start is not null then
  jsonb_build_object('source',saved.source,'grid',saved.grid,'revision',saved.revision,'at',saved.updated_at,'stale',saved.source<>src) end);
end$$;
revoke all on function public.central_night_plan(text,jsonb) from public,anon,authenticated;
grant execute on function public.central_night_plan(text,jsonb) to authenticated;
