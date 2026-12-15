-- Per-person day rate with an effective date (Depart pay → Set rate). From that date the rate is used instead of the agency rate.
create table worker_rates (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references workers(id) on delete cascade,
  rate numeric(12,2) not null check (rate >= 0),
  effective_from date not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (worker_id, effective_from)
);
create index on worker_rates (worker_id, effective_from);
