create table central_private.day_print_layout(
 id boolean primary key check(id), settings jsonb not null
);
alter table central_private.day_print_layout enable row level security;
revoke all on central_private.day_print_layout from public,anon,authenticated;
create function public.central_day_print_layout(p_period uuid, p_revision uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(central_private.admin_current_session(),false) then raise insufficient_privilege;end if;
 if not exists(select 1 from public.shift_rosters r join public.shift_periods p on p.id=r.period_id
 where p.shift_kind='day' and p.id=p_period and r.roster_data->>'revision'=p_revision::text) then return '{"conflict":true}'::jsonb;end if;
 return (select settings from central_private.day_print_layout where id);
end $$;
revoke all on function public.central_day_print_layout(uuid,uuid) from public,anon;
grant execute on function public.central_day_print_layout(uuid,uuid) to authenticated;
