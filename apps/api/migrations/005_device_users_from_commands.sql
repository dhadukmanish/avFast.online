-- Machines that accepted "add user" commands but were not re-read: record those users now, so the Workers grid shows "On 2".
insert into device_users (device_id, pin, name, pri)
select distinct on (c.device_id, pin) c.device_id,
  substring(c.command from 'PIN=([^\t]+)') as pin,
  coalesce(substring(c.command from 'Name=([^\t]*)'), ''),
  coalesce(substring(c.command from 'Pri=([0-9]+)')::int, 0)
from device_commands c
where c.status = 'done' and c.result >= 0 and c.command like 'DATA UPDATE USERINFO PIN=%'
order by c.device_id, pin, c.id desc
on conflict (device_id, pin) do nothing;
