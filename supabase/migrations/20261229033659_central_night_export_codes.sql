-- Keep personnel numbers separate from stored wish snapshots and public static files.
create function public.central_night_export_codes(target_month date, expected_revision uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare codes jsonb;
begin
 if not coalesce(central_private.admin_current_session(),false) then raise insufficient_privilege;end if;
 select jsonb_object_agg(s.id::text,s.staff_code) into codes
 from central_private.night_plans p
 cross join lateral jsonb_array_elements(p.source->'people') person
 join central_private.night_staff s on s.id::text=person->>'id'
 where p.month_start=target_month and p.revision=expected_revision;
 return jsonb_build_object('codes',codes);
end $$;
revoke all on function public.central_night_export_codes(date,uuid) from public,anon;
grant execute on function public.central_night_export_codes(date,uuid) to authenticated;
