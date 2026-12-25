-- Bill lines: a 2nd quantity with its own unit (amount = qty × qty2 × rate).
alter table vendor_bill_lines add column if not exists qty2 numeric(12,3);
alter table vendor_bill_lines add column if not exists unit2 text;
-- Parent bill (main bill) or Child bill (belongs to a parent bill of the same agency).
alter table vendor_bills add column if not exists bill_kind text not null default 'parent';
alter table vendor_bills add column if not exists parent_id uuid references vendor_bills(id);
create index if not exists vendor_bills_parent_idx on vendor_bills (parent_id) where parent_id is not null;
