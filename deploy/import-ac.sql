-- Used by import-ac.sh: temp table j(d jsonb) holds the export from avfast.in.
begin;
insert into companies (ac_id, name, gst_no, address)
  select (x->>'id')::uuid, x->>'name', nullif(x->>'gst_no',''), nullif(x->>'address','') from j, jsonb_array_elements(d->'companies') x
  on conflict (ac_id) do update set name = excluded.name, gst_no = excluded.gst_no, address = excluded.address;

insert into clients (ac_id, name, mobile, gst_no, address)
  select (x->>'id')::uuid, x->>'name', nullif(x->>'mobile',''), nullif(x->>'gst_no',''), nullif(x->>'address','') from j, jsonb_array_elements(d->'clients') x
  on conflict (ac_id) do update set name = excluded.name, mobile = excluded.mobile, gst_no = excluded.gst_no, address = excluded.address;

insert into sites (ac_id, name, company_id, client_id, is_active, contact_person, contact_mobile, city, address)
  select (x->>'id')::uuid, x->>'name',
    (select id from companies where ac_id = (x->>'company_id')::uuid),
    (select id from clients where ac_id = (x->>'client_id')::uuid),
    coalesce((x->>'is_active')::boolean, true), nullif(x->>'contact_person',''), nullif(x->>'contact_mobile',''), nullif(x->>'city',''), nullif(x->>'address','')
  from j, jsonb_array_elements(d->'sites') x
  on conflict (ac_id) do update set name = excluded.name, company_id = excluded.company_id, client_id = excluded.client_id,
    contact_person = coalesce(excluded.contact_person, sites.contact_person), contact_mobile = coalesce(excluded.contact_mobile, sites.contact_mobile),
    city = coalesce(excluded.city, sites.city), address = coalesce(excluded.address, sites.address);

insert into work_types (name)
  select distinct trim(x->>'name') from j, jsonb_array_elements(d->'work_types') x where trim(x->>'name') <> ''
  on conflict (lower(name)) do nothing;

insert into agencies (ac_id, name, gst_no, pan_no, is_active, bank_name, account_no, ifsc_code, address, contact_person, mobile)
  select (x->>'id')::uuid, x->>'name', nullif(x->>'gst_no',''), nullif(x->>'pan_no',''), coalesce((x->>'is_active')::boolean, true),
    nullif(x->>'bank_name',''), nullif(x->>'account_no',''), nullif(x->>'ifsc_code',''), nullif(x->>'address',''), nullif(x->>'contact_person',''), nullif(x->>'mobile','')
  from j, jsonb_array_elements(d->'agencies') x
  on conflict (ac_id) do update set name = excluded.name, gst_no = excluded.gst_no, pan_no = excluded.pan_no, bank_name = excluded.bank_name,
    account_no = excluded.account_no, ifsc_code = excluded.ifsc_code, address = coalesce(excluded.address, agencies.address),
    contact_person = coalesce(excluded.contact_person, agencies.contact_person), mobile = coalesce(excluded.mobile, agencies.mobile);

insert into agency_work_types (agency_id, work_type_id)
  select a.id, t.id from j, jsonb_array_elements(d->'agencies') x
  join agencies a on a.ac_id = (x->>'id')::uuid
  cross join lateral jsonb_array_elements_text(case when jsonb_typeof(x->'work_types') = 'array' then x->'work_types' else '[]'::jsonb end) wt
  join work_types t on lower(t.name) = lower(trim(wt))
  on conflict do nothing;

select (select count(*) from companies) as companies, (select count(*) from clients) as clients, (select count(*) from sites) as sites,
       (select count(*) from agencies) as agencies, (select count(*) from work_types) as work_types;
commit;
