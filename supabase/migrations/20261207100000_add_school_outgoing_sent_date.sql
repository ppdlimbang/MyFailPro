-- Store the actual dispatch date on school-owned outgoing correspondence.
begin;

alter table public.ped_correspondence
  add column if not exists school_sent_date date;

grant update (school_sent_date)
  on public.ped_correspondence to authenticated;

create or replace function public.ped_protect_school_sent_date()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE'
    and new.school_sent_date is distinct from old.school_sent_date
    and (not (select public.ped_is_school())
      or new.owner_id is distinct from (select public.current_workspace_owner())
      or new.category is distinct from 'school_in') then
    raise exception 'Tarikh Hantar Surat hanya boleh diurus oleh akaun sekolah.'
      using errcode = '42501';
  end if;

  if tg_op = 'INSERT'
    and new.school_sent_date is not null
    and (not (select public.ped_is_school())
      or new.owner_id is distinct from (select public.current_workspace_owner())
      or new.category is distinct from 'school_in') then
    raise exception 'Tarikh Hantar Surat hanya boleh diurus oleh akaun sekolah.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists ped_protect_school_sent_date on public.ped_correspondence;
create trigger ped_protect_school_sent_date
before insert or update on public.ped_correspondence
for each row execute function public.ped_protect_school_sent_date();

revoke all on function public.ped_protect_school_sent_date() from public, anon;
grant execute on function public.ped_protect_school_sent_date() to authenticated;

notify pgrst, 'reload schema';
commit;
