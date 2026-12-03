begin;

create sequence if not exists public.ped_tracking_poslaju_seq start with 1;
create sequence if not exists public.ped_tracking_pos_biasa_seq start with 1;

alter table public.ped_correspondence
  add column if not exists delivery_tracking_numbers jsonb not null default '{}'::jsonb;

alter table public.ped_correspondence
  drop constraint if exists ped_correspondence_delivery_tracking_numbers_object,
  add constraint ped_correspondence_delivery_tracking_numbers_object
    check (jsonb_typeof(delivery_tracking_numbers) = 'object');

create or replace function public.ped_set_delivery_tracking_numbers()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  tracking jsonb := '{}'::jsonb;
begin
  if new.category <> 'outgoing' then
    new.delivery_tracking_numbers := '{}'::jsonb;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    tracking := coalesce(old.delivery_tracking_numbers, '{}'::jsonb);
  end if;

  if not ('POSLAJU' = any(new.delivery_methods)) then
    tracking := tracking - 'POSLAJU';
  elsif nullif(tracking ->> 'POSLAJU', '') is null then
    tracking := tracking || jsonb_build_object(
      'POSLAJU', 'PL-' || lpad(nextval('public.ped_tracking_poslaju_seq'::regclass)::text, 3, '0')
    );
  end if;

  if not ('POS BIASA' = any(new.delivery_methods)) then
    tracking := tracking - 'POS BIASA';
  elsif nullif(tracking ->> 'POS BIASA', '') is null then
    tracking := tracking || jsonb_build_object(
      'POS BIASA', 'PB-' || lpad(nextval('public.ped_tracking_pos_biasa_seq'::regclass)::text, 3, '0')
    );
  end if;

  new.delivery_tracking_numbers := tracking;
  return new;
end;
$$;

drop trigger if exists ped_set_delivery_tracking_numbers on public.ped_correspondence;
create trigger ped_set_delivery_tracking_numbers
before insert or update on public.ped_correspondence
for each row execute function public.ped_set_delivery_tracking_numbers();

grant select (delivery_tracking_numbers) on public.ped_correspondence to authenticated;
revoke all on function public.ped_set_delivery_tracking_numbers() from public;
grant execute on function public.ped_set_delivery_tracking_numbers() to authenticated;

notify pgrst, 'reload schema';
commit;
