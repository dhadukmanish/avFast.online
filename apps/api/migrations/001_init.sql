-- AvFast.online labour management: initial schema.
-- Money numeric(12,2); hours numeric(6,2); dates are `date` (IST work date); instants timestamptz.

create extension if not exists pgcrypto;

create table users (
  id uuid primary key default gen_random_uuid(),
  username text not null,
  name text not null default '',
  mobile text,
  password_hash text not null,
  role text not null default 'supervisor' check (role in ('admin','supervisor','viewer')),
  all_sites boolean not null default false,
  is_active boolean not null default true,
  token_version int not null default 0,
  created_at timestamptz not null default now()
);
create unique index users_username_key on users (lower(username));

create table settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table activity_log (
  id bigserial primary key,
  user_id uuid,
  action text not null,
  detail text not null default '',
  created_at timestamptz not null default now()
);

-- ---------- masters (first filled from avfast.in by deploy/import-ac.sh; ac_id keeps the link) ----------
create table companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  gst_no text,
  phone text,
  is_active boolean not null default true,
  ac_id uuid unique,
  created_at timestamptz not null default now()
);

create table clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  mobile text,
  address text,
  gst_no text,
  is_active boolean not null default true,
  ac_id uuid unique,
  created_at timestamptz not null default now()
);

create table sites (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies(id),
  client_id uuid references clients(id),
  name text not null,
  address text,
  city text,
  police_station text,
  contact_person text,
  contact_mobile text,
  latitude double precision,
  longitude double precision,
  geofence_m int not null default 300,
  is_active boolean not null default true,
  ac_id uuid unique,
  created_at timestamptz not null default now()
);

create table user_sites (
  user_id uuid not null references users(id) on delete cascade,
  site_id uuid not null references sites(id) on delete cascade,
  primary key (user_id, site_id)
);

create table work_types (
  id serial primary key,
  name text not null
);
create unique index work_types_name_key on work_types (lower(name));

create table agencies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  contact_person text,
  mobile text,
  address text,
  gst_no text,
  pan_no text,
  license_no text,            -- labour contractor registration / licence (police form row 7)
  license_file text,          -- proof upload
  contract_type text not null default 'attendance' check (contract_type in ('attendance','lumpsum')),
  bank_name text,
  account_no text,
  ifsc_code text,
  is_active boolean not null default true,
  ac_id uuid unique,
  created_at timestamptz not null default now()
);

create table agency_work_types (
  agency_id uuid not null references agencies(id) on delete cascade,
  work_type_id int not null references work_types(id) on delete cascade,
  primary key (agency_id, work_type_id)
);

-- ---------- workers ----------
create sequence worker_code_seq;
create table workers (
  id uuid primary key default gen_random_uuid(),
  code text not null default ('W' || lpad(nextval('worker_code_seq')::text, 4, '0')),
  device_pin text,                       -- enrollment number on the eSSL device(s)
  name text not null,
  father_name text,
  gender text,
  dob date,
  mobile text,
  photo_file text,
  face_descriptor jsonb,                 -- 128 numbers, for mobile face match
  agency_id uuid references agencies(id),
  site_id uuid references sites(id),
  work_type_id int references work_types(id),
  work_division text,
  employment_type text not null default 'contract' check (employment_type in ('contract','permanent')),
  pay_to text not null default 'agency' check (pay_to in ('agency','worker')),
  rate_type text not null default 'hour' check (rate_type in ('hour','day')),
  rate numeric(12,2) not null default 0,
  pay_scale text,
  surat_address text,
  native_address text,
  native_village text,
  native_district text,
  native_state text,
  native_police_station text,
  native_police_phone text,
  sarpanch_name text,
  sarpanch_mobile text,
  relative1_name text, relative1_mobile text,
  relative2_name text, relative2_mobile text,
  landlord_name text, landlord_mobile text,
  acquaintance1_name text, acquaintance1_mobile text,
  acquaintance2_name text, acquaintance2_mobile text,
  aadhaar_no text,
  driving_license_no text,
  election_card_no text,
  bank_name text, account_no text, ifsc_code text, upi_id text,
  joined_on date,
  left_on date,
  status text not null default 'active' check (status in ('active','left')),
  police_status text not null default 'pending' check (police_status in ('pending','submitted','approved','rejected')),
  police_submitted_on date,
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
create unique index workers_code_key on workers (code);
create unique index workers_device_pin_key on workers (device_pin) where device_pin is not null and status = 'active';
create index workers_site_idx on workers (site_id);
create index workers_agency_idx on workers (agency_id);

create table worker_documents (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references workers(id) on delete cascade,
  kind text not null check (kind in ('aadhaar_front','aadhaar_back','election','license','photo','other')),
  label text,
  file_key text not null,
  created_at timestamptz not null default now()
);
create index worker_documents_worker_idx on worker_documents (worker_id);

-- ---------- attendance ----------
create table devices (
  id uuid primary key default gen_random_uuid(),
  serial_no text not null unique,
  name text not null default '',
  site_id uuid references sites(id),
  is_active boolean not null default true,
  last_seen_at timestamptz,
  last_ip text,
  info text,
  att_stamp text,
  op_stamp text,
  created_at timestamptz not null default now()
);

create table device_commands (
  id serial primary key,
  device_id uuid not null references devices(id) on delete cascade,
  command text not null,
  status text not null default 'pending' check (status in ('pending','sent','done','failed')),
  result int,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  done_at timestamptz
);
create index device_commands_pending_idx on device_commands (device_id) where status = 'pending';

-- Users the device reports (PIN + name typed on the device). Helps link device PINs to workers.
create table device_users (
  device_id uuid not null references devices(id) on delete cascade,
  pin text not null,
  name text not null default '',
  seen_at timestamptz not null default now(),
  primary key (device_id, pin)
);

create table punches (
  id bigserial primary key,
  worker_id uuid references workers(id),
  device_pin text,
  device_id uuid references devices(id),
  site_id uuid references sites(id),
  punch_at timestamptz not null,
  work_date date not null,
  source text not null check (source in ('device','mobile','manual')),
  verify_mode int,
  latitude double precision,
  longitude double precision,
  accuracy_m int,
  distance_m int,
  outside_fence boolean not null default false,
  selfie_file text,
  face_score real,
  is_deleted boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now()
);
create unique index punches_device_dedupe_key on punches (device_id, device_pin, punch_at) where device_id is not null;
create index punches_worker_date_idx on punches (worker_id, work_date) where not is_deleted;
create index punches_site_date_idx on punches (site_id, work_date) where not is_deleted;
create index punches_unlinked_idx on punches (device_pin) where worker_id is null;

-- Manual correction of one worker-day: replaces the computed hours.
create table attendance_overrides (
  worker_id uuid not null references workers(id) on delete cascade,
  work_date date not null,
  hours numeric(6,2) not null check (hours >= 0 and hours <= 24),
  note text,
  created_by uuid,
  created_at timestamptz not null default now(),
  primary key (worker_id, work_date)
);

-- ---------- money ----------
-- Advance / deduction given to a worker or an agency; reduces the payout.
create table advances (
  id uuid primary key default gen_random_uuid(),
  entry_date date not null,
  agency_id uuid references agencies(id),
  worker_id uuid references workers(id),
  site_id uuid references sites(id),
  amount numeric(12,2) not null check (amount > 0),
  note text,
  is_deleted boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now(),
  check (agency_id is not null or worker_id is not null)
);

-- Lumpsum (contract) work bill of an agency: work done for a fixed amount, not by attendance.
create table work_bills (
  id uuid primary key default gen_random_uuid(),
  bill_date date not null,
  agency_id uuid not null references agencies(id),
  site_id uuid references sites(id),
  description text not null,
  quantity numeric(12,2),
  unit text,
  rate numeric(12,2),
  amount numeric(12,2) not null check (amount > 0),
  is_deleted boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now()
);

create table payments (
  id uuid primary key default gen_random_uuid(),
  pay_date date not null,
  agency_id uuid references agencies(id),
  worker_id uuid references workers(id),
  site_id uuid references sites(id),
  period_from date,
  period_to date,
  amount numeric(12,2) not null check (amount > 0),
  mode text not null default 'cash',
  reference text,
  note text,
  is_deleted boolean not null default false,
  created_by uuid,
  created_at timestamptz not null default now(),
  check ((agency_id is null) <> (worker_id is null))
);
create index payments_agency_idx on payments (agency_id) where not is_deleted;
create index payments_worker_idx on payments (worker_id) where not is_deleted;

insert into settings (key, value) values
  ('org', '{"name":"AvFast","address":"","phone":""}'),
  ('attendance', '{"cutoffHour":4,"dedupeMinutes":2,"faceThreshold":0.5}');
