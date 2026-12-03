begin;

-- Backfill only the tracking column. Temporarily disable the school access
-- validator because this migration runs without an authenticated user session.
-- Keep the tracking trigger enabled so it assigns numbers with the live sequences.
alter table public.ped_correspondence disable trigger ped_validate_school_record;
alter table public.ped_correspondence disable trigger ped_correspondence_set_updated_at;
alter table public.ped_correspondence disable trigger link_ped_outgoing_school_recipients;

do $$
declare
  target record;
begin
  for target in
    select id
      from public.ped_correspondence
     where category = 'outgoing'
       and (
         ('POSLAJU' = any(delivery_methods)
           and nullif(delivery_tracking_numbers ->> 'POSLAJU', '') is null)
         or ('POS BIASA' = any(delivery_methods)
           and nullif(delivery_tracking_numbers ->> 'POS BIASA', '') is null)
       )
     order by correspondence_date, created_at, id
  loop
    update public.ped_correspondence
       set delivery_tracking_numbers = delivery_tracking_numbers
     where id = target.id;
  end loop;
end;
$$;

alter table public.ped_correspondence enable trigger ped_validate_school_record;
alter table public.ped_correspondence enable trigger ped_correspondence_set_updated_at;
alter table public.ped_correspondence enable trigger link_ped_outgoing_school_recipients;

notify pgrst, 'reload schema';
commit;
