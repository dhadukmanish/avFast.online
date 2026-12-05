-- Privilege of each user on each machine (0 = normal, >0 = admin), read from the machine's user list.
-- Name updates and deletes sent to a machine must never touch an admin.
alter table device_users add column if not exists pri int;
alter table devices add column if not exists users_read_at timestamptz;
