-- Punches imported from eSSL Excel reports (old months, before the machines were connected). Kept apart from live machine punches.
alter table punches drop constraint if exists punches_source_check;
alter table punches add constraint punches_source_check check (source in ('device','mobile','manual','import'));
