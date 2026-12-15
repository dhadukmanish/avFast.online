-- Per-agency attendance rules (shift, grace, miss punch, OT …), set by the client in Depart pay → Rules.
alter table agencies add column att_rules jsonb;
