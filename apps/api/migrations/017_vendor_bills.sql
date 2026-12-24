-- Bills (invoice) of agencies / vendors that are neither Depart nor Salaried (e.g. xerox shop, material supplier),
-- with part payments against each bill.
create table if not exists vendor_bills (
  id uuid primary key default gen_random_uuid(),
  bill_no bigserial,
  agency_id uuid not null references agencies(id),
  site_id uuid references sites(id),
  bill_date date not null,
  ref_no text,
  note text,
  total numeric(12,2) not null check (total > 0),
  is_deleted boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index if not exists vendor_bills_agency_idx on vendor_bills (agency_id, bill_date) where not is_deleted;

create table if not exists vendor_bill_lines (
  id bigserial primary key,
  bill_id uuid not null references vendor_bills(id) on delete cascade,
  sort int not null default 0,
  description text not null,
  qty numeric(12,3),
  unit text,
  rate numeric(12,2),
  amount numeric(12,2) not null
);
create index if not exists vendor_bill_lines_bill_idx on vendor_bill_lines (bill_id);

create table if not exists vendor_bill_payments (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references vendor_bills(id),
  agency_id uuid not null references agencies(id),
  receipt uuid not null,
  pay_date date not null,
  amount numeric(12,2) not null check (amount > 0),
  mode text not null default 'cash',
  reference text,
  note text,
  is_deleted boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists vendor_bill_payments_bill_idx on vendor_bill_payments (bill_id) where not is_deleted;
