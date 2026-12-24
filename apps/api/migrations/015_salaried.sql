-- Salaried staff agencies: each person has a fixed monthly salary; pay = salary ÷ month days × days present (like Depart).
alter table agencies add column if not exists is_salaried boolean not null default false;
alter table agencies add column if not exists salary_basis text not null default 'month' check (salary_basis in ('month', '30', '26'));
alter table workers add column if not exists salary numeric(12,2);
