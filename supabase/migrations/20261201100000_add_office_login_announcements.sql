begin;

create table if not exists public.login_announcements (
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  message text not null check (char_length(btrim(message)) between 1 and 1200),
  is_active boolean not null default true,
  updated_by uuid not null references public.profiles(id),
  updated_at timestamptz not null default now()
);

create index if not exists login_announcements_active_updated_idx
  on public.login_announcements (updated_at desc)
  where is_active;

drop trigger if exists login_announcements_set_updated_at on public.login_announcements;
create trigger login_announcements_set_updated_at
before update on public.login_announcements
for each row execute function public.set_updated_at();

alter table public.login_announcements enable row level security;

drop policy if exists login_announcements_public_active_select on public.login_announcements;
create policy login_announcements_public_active_select
on public.login_announcements for select to anon
using (is_active);

drop policy if exists login_announcements_authenticated_select on public.login_announcements;
create policy login_announcements_authenticated_select
on public.login_announcements for select to authenticated
using (
  is_active
  or (
    owner_id = (select public.current_workspace_owner())
    and (select public.can_access_ped())
    and (select public.ped_is_office())
  )
);

drop policy if exists login_announcements_office_insert on public.login_announcements;
create policy login_announcements_office_insert
on public.login_announcements for insert to authenticated
with check (
  owner_id = (select public.current_workspace_owner())
  and updated_by = (select auth.uid())
  and (select public.can_access_ped())
  and (select public.ped_is_office())
);

drop policy if exists login_announcements_office_update on public.login_announcements;
create policy login_announcements_office_update
on public.login_announcements for update to authenticated
using (
  owner_id = (select public.current_workspace_owner())
  and (select public.can_access_ped())
  and (select public.ped_is_office())
)
with check (
  owner_id = (select public.current_workspace_owner())
  and updated_by = (select auth.uid())
  and (select public.can_access_ped())
  and (select public.ped_is_office())
);

revoke all on public.login_announcements from public;
revoke all on public.login_announcements from anon, authenticated;
grant select (title, message, is_active, updated_at) on public.login_announcements to anon;
grant select on public.login_announcements to authenticated;
grant insert, update on public.login_announcements to authenticated;

commit;
