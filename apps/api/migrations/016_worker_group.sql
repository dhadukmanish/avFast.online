-- A free group name for workers (pick many → give a group → filter by it anywhere).
alter table workers add column if not exists group_name text;
create index if not exists workers_group_idx on workers (group_name) where group_name is not null;
