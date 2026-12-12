-- One agency payment split worker by worker (Depart pay): the agency's khata gets the payment, each worker's share is kept here.
create table payment_lines (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references payments(id) on delete cascade,
  worker_id uuid not null references workers(id),
  amount numeric(12,2) not null check (amount > 0)
);
create index on payment_lines (worker_id);
create index on payment_lines (payment_id);
