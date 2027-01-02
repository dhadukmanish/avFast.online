-- "Custom" users: only the pages / actions ticked for them ("module.action", e.g. police.print).
alter table users drop constraint if exists users_role_check;
alter table users add constraint users_role_check check (role in ('admin', 'supervisor', 'viewer', 'custom'));
alter table users add column if not exists perms text[] not null default '{}';
