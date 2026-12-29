-- Keep automatic opening, without automatic deadlines. Existing periods are untouched.
alter table central_private.night_months disable trigger night_set_deadline;

select cron.schedule('central-open-next-day-month-jst','0 15 * * *',$day$
 insert into public.shift_periods(month_start,shift_kind,is_open,submission_deadline)
 select target,'day',true,null from (
   select (date_trunc('month',now() at time zone 'Asia/Tokyo')+interval '1 month')::date target
 ) t
 where target>=date '2027-02-01'
 on conflict(month_start,shift_kind) do nothing;
$day$);

select cron.schedule('central-night-intake-jst','0 15 * * *',$night$
 insert into central_private.night_months(month_start,is_open,submission_deadline)
 select target,true,null from (
   select (date_trunc('month',now() at time zone 'Asia/Tokyo')+interval '1 month')::date target
 ) t
 where target>=date '2027-02-01'
 and not exists(select 1 from central_private.night_plans where month_start=target and confirmed_at is not null)
 on conflict(month_start) do nothing;
$night$);