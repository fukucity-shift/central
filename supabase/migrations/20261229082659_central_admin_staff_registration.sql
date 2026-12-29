create or replace function public.central_day_pin_status()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(central_private.admin_current_session(),false) then raise insufficient_privilege; end if;
 return (select coalesce(jsonb_object_agg(s.id::text,jsonb_build_object(
 'ready',p.staff_id is not null,'shared',exists(select from central_private.night_staff n where n.day_staff_id=s.id and n.active)
 )),'{}'::jsonb) from public.staff s left join central_private.staff_pin p on p.staff_id=s.id);
end $$;
revoke all on function public.central_day_pin_status() from public,anon;
grant execute on function public.central_day_pin_status() to authenticated;

alter table central_private.night_staff alter column staff_code drop not null;

create or replace function public.central_night_registration(op text,payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 sid uuid; did uuid; day_name text; staff_name text:=btrim(payload->>'name',E' \t\r\n　');
 num text:=nullif(btrim(payload->>'code',E' \t\r\n　'),'');
begin
 if not coalesce(central_private.admin_current_session(),false) then raise insufficient_privilege; end if;
 if op='list' then
  return jsonb_build_object('days',(select coalesce(jsonb_agg(jsonb_build_object('id',d.id,'name',d.display_name,'ready',p.staff_id is not null) order by d.sort_order,d.display_name),'[]')
    from public.staff d left join central_private.staff_pin p on p.staff_id=d.id
    where d.active and not exists(select from central_private.night_staff n where n.day_staff_id=d.id)),
    'pending',(select coalesce(jsonb_agg(id),'[]') from central_private.night_staff where active and staff_code is null));
 end if;
 if op is null or op not in ('create','assign') then raise exception 'invalid operation';end if;
 if length(num)>64 or num ~ '[[:cntrl:]]' then return '{"error":"職員番号を確認してください。"}'; end if;
 perform pg_advisory_xact_lock(89071245);
 if exists(select from central_private.night_staff where staff_code=num) then return '{"error":"登録済みの職員番号です。"}';end if;
 if op='assign' then
  sid:=(payload->>'id')::uuid;
  if num is null then return '{"error":"職員番号を入力してください。"}';end if;
  update central_private.night_staff set staff_code=num where id=sid and staff_code is null and active;
  if not found then return '{"error":"登録状態が変わりました。再読み込みしてください。"}';end if;
 else
  if staff_name is null or length(staff_name) not between 1 and 100 or staff_name ~ '[[:cntrl:]]' then return '{"error":"職員名を確認してください。"}';end if;
  if payload->>'kind'='shared' then
   did:=(payload->>'dayId')::uuid;
   select display_name into day_name from public.staff where id=did and active for share;
   if not found or day_name is distinct from payload->>'dayName' or exists(select from central_private.night_staff where day_staff_id=did) then
    return '{"error":"兼務者の登録状態を確認し、再読み込みしてください。"}';
   end if;
  elsif payload->>'kind' is distinct from 'night' then raise exception 'invalid kind';end if;
  if exists(select from central_private.night_staff where regexp_replace(display_name,'[[:space:]　]','','g')=regexp_replace(staff_name,'[[:space:]　]','','g')) then
   return '{"error":"同じ氏名が登録済みです。同姓同名の場合は区別できる表示名を入力してください。"}';
  end if;
  insert into central_private.night_staff(staff_code,display_name,day_staff_id,sort_order,blank_means_available)
   values(num,staff_name,did,(select coalesce(max(sort_order),0)+1 from central_private.night_staff),false) returning id into sid;
 end if;
 insert into central_private.admin_audit(actor_id,action,target_table,target_id)
  values(auth.uid(),case when op='create' then 'insert' else 'update' end,'night_staff',sid::text);
 return jsonb_build_object('id',sid);
end $$;
revoke all on function public.central_night_registration(text,jsonb) from public,anon;
grant execute on function public.central_night_registration(text,jsonb) to authenticated;
