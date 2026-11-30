-- Let each school store its own reference for letters received from its Pejabat.
begin;

alter table public.ped_correspondence_school_recipients
  add column if not exists school_reference_file_number text not null default '',
  add column if not exists school_reference_letter_number text not null default '';

alter table public.ped_correspondence_school_recipients
  drop constraint if exists ped_correspondence_school_recipient_letter_number_digits,
  add constraint ped_correspondence_school_recipient_letter_number_digits
    check (school_reference_letter_number = '' or school_reference_letter_number ~ '^[0-9]+$');

create or replace function public.ped_school_update_outgoing_recipient_reference(
  p_correspondence_id uuid,
  p_reference_file_number text,
  p_reference_letter_number text,
  p_status text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  recipient public.ped_correspondence_school_recipients;
  current_school_id uuid := (select public.current_workspace_owner());
  assigned_office_id uuid := (select public.ped_school_office_id());
begin
  if not (select public.can_access_ped()) or not (select public.ped_is_school()) then
    raise exception 'Hanya akaun sekolah penerima boleh mengemas kini maklumat ini.' using errcode = '42501';
  end if;
  if coalesce(p_reference_letter_number, '') <> ''
    and p_reference_letter_number !~ '^[0-9]+$' then
    raise exception 'No. Surat hendaklah menggunakan digit sahaja.' using errcode = '23514';
  end if;
  if p_status is null or p_status not in ('Dihantar', 'Belum diminit', 'Dalam proses', 'Sudah diminit', 'Selesai') then
    raise exception 'Pilih status penerimaan yang sah.' using errcode = '23514';
  end if;

  select school_recipient.* into recipient
    from public.ped_correspondence_school_recipients as school_recipient
    join public.ped_correspondence as letter
      on letter.id = school_recipient.correspondence_id
   where school_recipient.correspondence_id = p_correspondence_id
     and school_recipient.school_id = current_school_id
     and school_recipient.office_id = assigned_office_id
     and letter.owner_id = assigned_office_id
     and letter.category = 'outgoing'
     and letter.recipient_type = 'school'
   for update of school_recipient;
  if not found then
    raise exception 'Surat ini bukan surat daripada Pejabat yang ditetapkan untuk sekolah anda.' using errcode = '42501';
  end if;
  if recipient.status = 'Dihantar' and p_status not in ('Dihantar', 'Belum diminit') then
    raise exception 'Tandakan surat sebagai diterima sebelum mengemas kini status.' using errcode = '23514';
  end if;

  update public.ped_correspondence_school_recipients
     set school_reference_file_number = btrim(coalesce(p_reference_file_number, '')),
         school_reference_letter_number = btrim(coalesce(p_reference_letter_number, '')),
         status = p_status,
         received_at = case when p_status = 'Belum diminit' then coalesce(received_at, now()) else received_at end,
         updated_at = now()
   where correspondence_id = p_correspondence_id
     and school_id = current_school_id
  returning * into recipient;

  return to_jsonb(recipient);
end;
$$;

revoke all on function public.ped_school_update_outgoing_recipient_reference(uuid, text, text, text) from public, anon;
grant execute on function public.ped_school_update_outgoing_recipient_reference(uuid, text, text, text) to authenticated;

notify pgrst, 'reload schema';
commit;
