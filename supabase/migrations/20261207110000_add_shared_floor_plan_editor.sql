begin;

create table if not exists public.shared_floor_plan_layouts (
  id text primary key check (id = 'myfailpro'),
  layout jsonb not null default '{}'::jsonb check (jsonb_typeof(layout) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.shared_floor_plan_layouts enable row level security;

create or replace function public.can_access_shared_floor_plan()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.profiles
     where id = (select auth.uid())
       and (
         role = 'admin'
         or (role = 'agency' and lower(btrim(agency_type)) in ('pejabat', 'jabatan', 'agensi'))
       )
  );
$$;

revoke all on function public.can_access_shared_floor_plan() from public;
grant execute on function public.can_access_shared_floor_plan() to authenticated;

drop policy if exists shared_floor_plan_layouts_select on public.shared_floor_plan_layouts;
create policy shared_floor_plan_layouts_select on public.shared_floor_plan_layouts
for select to authenticated
using ((select public.can_access_shared_floor_plan()));

drop policy if exists shared_floor_plan_layouts_update on public.shared_floor_plan_layouts;
create policy shared_floor_plan_layouts_update on public.shared_floor_plan_layouts
for update to authenticated
using ((select public.can_access_shared_floor_plan()))
with check ((select public.can_access_shared_floor_plan()));

grant select, update on public.shared_floor_plan_layouts to authenticated;

drop trigger if exists shared_floor_plan_layouts_set_updated_at on public.shared_floor_plan_layouts;
create trigger shared_floor_plan_layouts_set_updated_at
before update on public.shared_floor_plan_layouts
for each row execute function public.set_updated_at();

insert into public.shared_floor_plan_layouts (id, layout)
values ('myfailpro', '{}'::jsonb)
on conflict (id) do nothing;

notify pgrst, 'reload schema';

commit;
