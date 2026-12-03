-- PAN card copy and the police-stamped form (proof of verification) as worker documents; PAN number on the worker.
alter table worker_documents drop constraint if exists worker_documents_kind_check;
alter table worker_documents add constraint worker_documents_kind_check
  check (kind in ('aadhaar_front','aadhaar_back','pan','election','license','police_stamp','photo','other'));
alter table workers add column if not exists pan_no text;
