-- The existing January intake and day shift rules remain unchanged.
create function central_private.night_cutoff(target date)
returns timestamptz language sql immutable strict set search_path='' as $$
 select (m + (15 + (11 - extract(isodow from m)::int)%7))::timestamp at time zone 'Asia/Tokyo'
 from (select (target-interval '1 month')::date m) t
$$;
revoke all on function central_private.night_cutoff(date) from public,anon,authenticated;

alter table central_private.night_months add column submission_deadline timestamptz;

-- Manual early opening uses the normal cutoff. Reopening after it is an exception.
create function central_private.night_set_deadline() returns trigger
language plpgsql set search_path='' as $$
declare cutoff timestamptz:=central_private.night_cutoff(new.month_start);
begin
 new.submission_deadline:=case when new.month_start>=date '2027-02-01'
   and new.is_open and statement_timestamp()<cutoff then cutoff end;
 return new;
end $$;
revoke all on function central_private.night_set_deadline() from public,anon,authenticated;
create trigger night_set_deadline before insert or update of is_open
 on central_private.night_months for each row execute function central_private.night_set_deadline();

-- Check deadline on staff reads and saves even if the midnight job is delayed.
do $patch$
declare src text:=pg_get_functiondef('public.central_night_staff_api(text,text,jsonb)'::regprocedure);
 guard text:='(is_open and (submission_deadline is null or statement_timestamp()<submission_deadline))';
 marker text:=$q$if not p.is_open then raise exception '受付を締め切りました';end if;$q$;
begin
 if strpos(src,'''editable'',is_open)')=0 or strpos(src,'night_months a where is_open or exists')=0
    or strpos(src,marker)=0 or strpos(src,'if not found and not p.is_open')=0 then
  raise exception 'Unexpected night API version';
 end if;
 src:=replace(src,'''editable'',is_open)','''editable'','||guard||')');
 src:=replace(src,'night_months a where is_open or exists','night_months a where '||guard||' or exists');
 src:=replace(src,marker,'if not p.is_open or clock_timestamp()>=p.submission_deadline then raise exception ''受付を締め切りました'';end if;');
 src:=replace(src,'if not found and not p.is_open','if not found and (not p.is_open or clock_timestamp()>=p.submission_deadline)');
 src:=replace(src,'''editable'',p.is_open,','''editable'',(p.is_open and (p.submission_deadline is null or clock_timestamp()<p.submission_deadline)),');
 execute src;
end $patch$;

do $test$
declare t date; cutoff timestamp;
begin
 for t in select generate_series('2027-02-01'::date,'2037-01-01'::date,'1 month')::date loop
  cutoff:=central_private.night_cutoff(t) at time zone 'Asia/Tokyo';
  if extract(isodow from cutoff)<>5 or extract(day from cutoff) not between 16 and 22
    or cutoff::time<>time '00:00' or date_trunc('month',cutoff)::date<>(t-interval '1 month')::date then
   raise exception 'wrong deadline for %',t;
  end if;
 end loop;
 create temporary table test_intake(month_start date primary key,is_open boolean,submission_deadline timestamptz) on commit drop;
 create trigger sample_deadline before insert or update of is_open on test_intake
 for each row execute function central_private.night_set_deadline();
 insert into test_intake values ('2027-01-01',true),('2027-02-01',true);
 if not exists(select from test_intake where month_start='2027-01-01' and submission_deadline is null)
 or (statement_timestamp()<'2027-01-22 00:00:00+09' and not exists(select from test_intake where month_start='2027-02-01' and submission_deadline='2027-01-22 00:00:00+09')) then raise exception 'initial condition';end if;
 update test_intake set is_open=false where month_start='2027-02-01';
 insert into test_intake values('2027-02-01',true) on conflict(month_start) do nothing;
 if exists(select from test_intake where month_start='2027-02-01' and is_open) then raise exception 'early closure overridden';end if;
end $test$;

-- Daily 00:00 JST. Never overwrite existing months, in particular early manual closures.
select cron.schedule('central-night-intake-jst','0 15 * * *',$job$
 update central_private.night_months set is_open=false
 where is_open and submission_deadline<=now();
 insert into central_private.night_months(month_start,is_open)
 select target,true from (
   select (date_trunc('month',now() at time zone 'Asia/Tokyo')+interval '1 month')::date target
 ) t
 where target>=date '2027-02-01' and now()<central_private.night_cutoff(target)
 and not exists(select 1 from central_private.night_plans where month_start=target and confirmed_at is not null)
 on conflict(month_start) do nothing;
$job$);