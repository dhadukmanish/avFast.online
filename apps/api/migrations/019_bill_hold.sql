-- Retention (hold): % held on a line and/or on the whole bill (bill % applies to what is left after line holds).
alter table vendor_bill_lines add column if not exists hold_pct numeric(5,2) not null default 0;
alter table vendor_bills add column if not exists hold_pct numeric(5,2) not null default 0;
alter table vendor_bills add column if not exists hold_amount numeric(12,2) not null default 0;
-- Hold released after work completion, fully or in parts; a released amount becomes payable.
create table if not exists vendor_bill_releases (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references vendor_bills(id),
  release_date date not null,
  amount numeric(12,2) not null check (amount > 0),
  pct numeric(6,2),
  note text,
  is_deleted boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists vendor_bill_releases_bill_idx on vendor_bill_releases (bill_id) where not is_deleted;
