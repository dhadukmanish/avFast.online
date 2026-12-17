-- Face / finger templates and user photos the machines upload (to copy a face enrolled on one machine to the other).
create table device_biodata (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references devices(id) on delete cascade,
  pin text not null,
  kind text not null,            -- FACE, BIODATA, USERPIC, BIOPHOTO, FP …
  idx text not null default '0', -- FID / No / Index of the template
  fields jsonb not null default '{}'::jsonb,
  data text,                     -- TMP / Content (base64), kept as the machine sent it
  received_at timestamptz not null default now(),
  unique (device_id, pin, kind, idx)
);
create index on device_biodata (pin);

-- Small log of what the machines post besides punches, to see the exact format (kept short).
create table device_uploads (
  id bigserial primary key,
  device_id uuid references devices(id) on delete cascade,
  table_name text,
  query text,
  bytes int,
  sample text,
  created_at timestamptz not null default now()
);
