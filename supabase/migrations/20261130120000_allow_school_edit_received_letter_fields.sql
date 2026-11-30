-- Store edits made by a school on its own copy of an office letter.
begin;

alter table public.ped_correspondence_school_recipients
  add column if not exists school_edits jsonb not null default '{}'::jsonb;

alter table public.ped_correspondence_school_recipients
  drop constraint if exists ped_correspondence_school_recipient_school_edits_object,
  add constraint ped_correspondence_school_recipient_school_edits_object
    check (jsonb_typeof(school_edits) = 'object');

create or replace function public.ped_school_update_outgoing_recipient_content(
  p_correspondence_id uuid,
  p_reference_file_number text,
  p_reference_letter_number text,
  p_school_edits jsonb,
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
  allowed_keys text[] := array[
    'correspondence_date', 'reference_number', 'correspondent', 'subject', 'origin_sector',
    'office_personal_file_number', 'delivery_methods', 'notes', 'attachment_path'
  ];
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
  if p_school_edits is null or jsonb_typeof(p_school_edits) <> 'object'
    or exists (select 1 from jsonb_object_keys(p_school_edits) as keys(key) where keys.key <> all(allowed_keys)) then
    raise exception 'Maklumat surat sekolah tidak sah.' using errcode = '23514';
  end if;
  if not (p_school_edits ?& array[
    'correspondence_date', 'reference_number', 'correspondent', 'subject', 'origin_sector',
    'office_personal_file_number', 'delivery_methods', 'notes'
  ]) then
    raise exception 'Semua pengisian surat sekolah diperlukan.' using errcode = '23514';
  end if;
  if coalesce(p_school_edits ->> 'correspondence_date', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception 'Tarikh surat tidak sah.' using errcode = '23514';
  end if;
  if p_school_edits ? 'reference_number'
    and jsonb_typeof(p_school_edits -> 'reference_number') not in ('string', 'null') then
    raise exception 'No. Fail Rujukan sekolah tidak sah.' using errcode = '23514';
  end if;
  if jsonb_typeof(p_school_edits -> 'correspondent') is distinct from 'string'
    or jsonb_typeof(p_school_edits -> 'subject') is distinct from 'string'
    or jsonb_typeof(p_school_edits -> 'origin_sector') is distinct from 'string'
    or jsonb_typeof(p_school_edits -> 'office_personal_file_number') is distinct from 'string'
    or jsonb_typeof(p_school_edits -> 'notes') is distinct from 'string' then
    raise exception 'Butiran surat sekolah tidak lengkap.' using errcode = '23514';
  end if;
  if jsonb_typeof(p_school_edits -> 'delivery_methods') is distinct from 'array' then
    raise exception 'Pilih kaedah penghantaran surat yang sah.' using errcode = '23514';
  end if;
  if exists (select 1 from jsonb_array_elements(p_school_edits -> 'delivery_methods') as items(value) where jsonb_typeof(items.value) <> 'string') then
    raise exception 'Kaedah penghantaran surat tidak sah.' using errcode = '23514';
  end if;
  if p_school_edits ? 'attachment_path'
    and p_school_edits -> 'attachment_path' <> 'null'::jsonb
    and (jsonb_typeof(p_school_edits -> 'attachment_path') <> 'string'
      or (p_school_edits ->> 'attachment_path') !~ ('^' || current_school_id::text || '/[A-Za-z0-9._-]+$')) then
    raise exception 'Lampiran sekolah tidak sah.' using errcode = '23514';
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
         school_edits = p_school_edits,
         status = p_status,
         received_at = case when p_status = 'Belum diminit' then coalesce(received_at, now()) else received_at end,
         updated_at = now()
   where correspondence_id = p_correspondence_id
     and school_id = current_school_id
  returning * into recipient;

  return to_jsonb(recipient);
end;
$$;

revoke all on function public.ped_school_update_outgoing_recipient_content(uuid, text, text, jsonb, text) from public, anon;
grant execute on function public.ped_school_update_outgoing_recipient_content(uuid, text, text, jsonb, text) to authenticated;

notify pgrst, 'reload schema';
commit;
