-- A correction can carry the IN / OUT time it was set with (hours = OUT − IN). Machine punches are not touched.
alter table attendance_overrides add column in_time time;
alter table attendance_overrides add column out_time time;
