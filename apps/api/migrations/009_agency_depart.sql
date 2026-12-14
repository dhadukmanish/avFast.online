-- "Depart" agencies (labour supply) get their own switch instead of a work type, and say how their people are paid:
-- 'agency' = one payment to the agency, 'person' = each worker is paid himself.
alter table agencies add column is_depart boolean not null default false;
alter table agencies add column depart_pay text not null default 'agency' check (depart_pay in ('agency','person'));
update agencies a set is_depart = true where exists (
  select 1 from agency_work_types x join work_types t on t.id = x.work_type_id where x.agency_id = a.id and lower(t.name) like 'depart%');
-- Keep today's behaviour: an agency whose workers are all paid one by one starts as 'person'.
update agencies a set depart_pay = 'person' where is_depart and not exists (select 1 from agency_rates r where r.agency_id = a.id and r.is_active)
  and exists (select 1 from workers w where w.agency_id = a.id and w.status = 'active' and w.pay_to = 'worker');
