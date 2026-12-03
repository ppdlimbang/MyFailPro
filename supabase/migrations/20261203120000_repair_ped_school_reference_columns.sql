-- Ensure school receipt edits have the reference fields expected by the
-- school-facing PeD update functions, including projects that skipped the
-- original incoming-reference migration.
begin;

alter table public.ped_correspondence_school_recipients
  add column if not exists school_reference_file_number text not null default '',
  add column if not exists school_reference_letter_number text not null default '';

alter table public.ped_correspondence_school_recipients
  drop constraint if exists ped_correspondence_school_recipient_letter_number_digits,
  add constraint ped_correspondence_school_recipient_letter_number_digits
    check (school_reference_letter_number = '' or school_reference_letter_number ~ '^[0-9]+$');

notify pgrst, 'reload schema';
commit;
