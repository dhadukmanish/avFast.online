-- Photos the machines take at each punch (ADMS table ATTPHOTO), so the office can see who really punched.
create table punch_photos (
  id bigserial primary key,
  device_id uuid not null references devices(id) on delete cascade,
  pin text,                       -- null when the machine could not recognise the face
  taken_at timestamptz,
  name text not null,             -- file name the machine sent, e.g. 20261217093015-212.jpg
  file_key text not null,
  bytes int not null,
  received_at timestamptz not null default now(),
  unique (device_id, name)
);
create index on punch_photos (taken_at);
create index on punch_photos (pin, taken_at);
alter table devices add column if not exists photo_stamp text;
