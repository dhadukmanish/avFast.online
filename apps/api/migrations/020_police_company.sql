-- Police form row 2 (company name) for a worker, when it differs from the site's company.
alter table workers add column if not exists police_company text;
-- Police form details common to all workers of an agency (company, work, employment type, pay scale, landlord,
-- acquaintances). A worker's own value, when filled, is shown instead.
alter table agencies add column if not exists police_defaults jsonb not null default '{}'::jsonb;
