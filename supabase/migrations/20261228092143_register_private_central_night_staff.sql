create table central_private.night_staff (
 id uuid primary key default gen_random_uuid(),
 staff_code text not null unique check (length(btrim(staff_code)) between 1 and 64),
 display_name text not null check (length(btrim(display_name)) between 1 and 100),
 day_staff_id uuid unique references public.staff(id) on delete restrict,
 sort_order integer not null,
 active boolean not null default true,
 blank_means_available boolean not null default false check (not blank_means_available),
 min_hours numeric check (min_hours >= 0),
 max_hours numeric check (max_hours >= 0),
 created_at timestamptz not null default now(),
 check (min_hours is null or max_hours is null or min_hours <= max_hours)
);
alter table central_private.night_staff enable row level security;
revoke all on central_private.night_staff from public,anon,authenticated;
comment on table central_private.night_staff is 'Central night roster. A null day_staff_id never authorizes access to a day PIN. Only verified links may be used.';