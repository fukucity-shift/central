-- Only the existing admin session policy can read the lock history.
create table public.day_roster_events (
 event_id bigint generated always as identity primary key,
 period_id uuid not null,
 happened_at timestamptz not null,
 actor_id uuid not null,
 action text not null check(action in ('finalize','unlock')),
 snapshot jsonb not null
);
create index day_roster_events_period on public.day_roster_events(period_id,event_id desc);
alter table public.day_roster_events enable row level security;
revoke all on public.day_roster_events from public, anon, authenticated;
grant select on public.day_roster_events to authenticated;
create policy admin_history on public.day_roster_events for select to authenticated
 using ((select central_private.admin_current_session()));

create function central_private.guard_day_roster() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 d jsonb := new.roster_data;
 op text := d->>'lock_action';
 actor uuid := auth.uid();
 prior jsonb;
 exempt text[] := array['revision','saved_by','status'];
begin
 if tg_op='UPDATE' then
  prior := old.roster_data;
  if new.period_id is distinct from old.period_id then raise exception 'immutable period'; end if;
 end if;
 if op is null then
  if (tg_op='UPDATE' and (prior->>'status') is distinct from 'draft')
    or (d->>'status') is distinct from 'draft' or d ?| array['lock_action','expected_revision'] then
   raise exception 'roster locked or invalid state';
  end if;
  return new;
 end if;
 if tg_op<>'UPDATE' or actor is null or not central_private.admin_current_session()
    or op not in ('finalize','unlock')
    or (prior->>'status') is distinct from (case when op='finalize' then 'draft' else 'final' end)
    or (d->>'status') is distinct from (case when op='finalize' then 'final' else 'draft' end)
    or (d->>'expected_revision') is distinct from (prior->>'revision')
    or (d->>'revision')::uuid is null or (d->>'revision')::uuid=(prior->>'revision')::uuid
    or (d->>'saved_by') is distinct from actor::text
    or (prior->>'shift_kind') is distinct from 'day'
    or (prior->>'period_id') is distinct from new.period_id::text then
   raise exception 'invalid transition';
 end if;
 d := d - array['lock_action','expected_revision'];
 if (d-exempt) is distinct from (prior-exempt) then raise exception 'cannot edit during transition'; end if;
 new.roster_data := d;
 new.updated_at := clock_timestamp();
 insert into public.day_roster_events(period_id,happened_at,actor_id,action,snapshot)
 values(new.period_id,new.updated_at,actor,op,case when op='finalize' then d else prior end);
 return new;
end $$;
revoke all on function central_private.guard_day_roster() from public, anon, authenticated;
create trigger day_roster_transition before insert or update on public.shift_rosters
 for each row execute function central_private.guard_day_roster();
