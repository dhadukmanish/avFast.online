-- Payments can be corrected (Payment history → Edit): who changed it last, and when.
alter table payments add column if not exists edited_at timestamptz;
alter table payments add column if not exists edited_by uuid;
