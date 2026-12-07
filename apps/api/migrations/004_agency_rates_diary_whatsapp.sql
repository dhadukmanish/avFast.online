-- How an agency is paid: one or more rate lines. Every payout = quantity × rate; the basis says where the quantity comes from.
--   headcount : people present per day (machine count, or supervisor's count)
--   hours     : worked hours ÷ day-hours (default 10) = days (machine IN/OUT, or supervisor's hours)
--   machine   : machine running hours (JCB …), entered by the supervisor
--   measure   : measured work (sq ft, meter, cu m, nos, lumpsum …), entered by the supervisor
create table agency_rates (
  id uuid primary key default gen_random_uuid(),
  agency_id uuid not null references agencies(id) on delete cascade,
  site_id uuid references sites(id),            -- null = every site
  name text not null,
  basis text not null check (basis in ('headcount','hours','machine','measure')),
  unit text not null default 'day',
  rate numeric(12,2) not null default 0,
  total_qty numeric(14,2),                      -- whole contract quantity (measure), optional
  source text not null default 'supervisor' check (source in ('machine','supervisor')),
  sort int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index on agency_rates (agency_id);

-- Supervisor's daily site diary: one quantity per rate line per day (rate_id null = the agency's note / photo of the day).
create table site_diary (
  id uuid primary key default gen_random_uuid(),
  entry_date date not null,
  site_id uuid not null references sites(id),
  agency_id uuid not null references agencies(id) on delete cascade,
  rate_id uuid references agency_rates(id) on delete cascade,
  qty numeric(14,2),
  note text,
  photo_file text,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (entry_date, site_id, agency_id, rate_id)
);
create index on site_diary (agency_id, entry_date);

alter table work_bills add column rate_id uuid references agency_rates(id);
alter table work_bills add column period_from date;
alter table work_bills add column period_to date;
alter table work_bills add column bill_file text;

-- WhatsApp messages sent from the app (Mital Infosys gateway, same as AskForBooking).
create table whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  event_type text not null,
  ref_id text,
  to_number text not null,
  message text not null,
  status text not null default 'SENT',
  error text,
  provider_message_id text,
  created_by uuid,
  created_at timestamptz not null default now()
);
