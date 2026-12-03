#!/usr/bin/env bash
# One-time copy of masters from avfast.in (AccountBook database on this same server) into AvFast.online:
# companies, clients, sites (with company, client, contact person, address), work types, agencies (+ first contact, work types).
# Safe to re-run: rows are matched by ac_id and updated, never duplicated. avfast.in data is only READ.
# Run as root on the server:  bash /opt/avfast-online/deploy/import-ac.sh
set -euo pipefail
cd "$(dirname "$0")/.."
AC_DB="${AC_DB:-accountbook_next}"
OUT=/tmp/avfast-ac-masters.json

echo "==> Reading masters from $AC_DB (read-only)"
sudo -u postgres psql -d "$AC_DB" -AtX -v ON_ERROR_STOP=1 > "$OUT" <<'SQL'
select json_build_object(
  'companies', coalesce((select json_agg(json_build_object('id', c.id, 'name', c.name, 'gst_no', c.gst_no,
      'address', concat_ws(', ', nullif(c.address,''), nullif(c.area,''), ci.name, st.name, nullif(c.pincode,'')))) 
    from companies c left join cities ci on ci.id = c.city_id left join states st on st.id = c.state_id where not c.is_deleted), '[]'),
  'clients', coalesce((select json_agg(json_build_object('id', id, 'name', name, 'mobile', mobile, 'gst_no', gst_no, 'address', address)) from clients where not is_deleted), '[]'),
  'sites', coalesce((select json_agg(json_build_object('id', s.id, 'name', s.name, 'company_id', s.company_id, 'is_active', s.is_active,
      'contact_person', s.contact_person_name, 'contact_mobile', s.contact_person_phone_no, 'city', ci.name,
      'address', concat_ws(', ', nullif(s.address,''), nullif(s.area,''), ci.name, nullif(s.pincode,'')),
      'client_id', (select cs.client_id from client_sites cs where cs.site_id = s.id limit 1)))
    from sites s left join cities ci on ci.id = s.city_id where not s.is_deleted), '[]'),
  'work_types', coalesce((select json_agg(json_build_object('id', id, 'name', name)) from work_types), '[]'),
  'agencies', coalesce((select json_agg(json_build_object('id', a.id, 'name', a.name, 'gst_no', a.gst_no, 'pan_no', a.pan_no, 'is_active', a.is_active,
      'bank_name', a.bank_name, 'account_no', a.account_no, 'ifsc_code', a.ifsc_code,
      'address', concat_ws(', ', nullif(a.address,''), ci.name, st.name),
      'contact_person', (select ac.name from agency_contacts ac where ac.agency_id = a.id order by ac.line_number limit 1),
      'mobile', (select ac.mobile from agency_contacts ac where ac.agency_id = a.id order by ac.line_number limit 1),
      'work_types', (select json_agg(t.name) from agency_work_types awt join work_types t on t.id = awt.work_type_id where awt.agency_id = a.id)))
    from agencies a left join cities ci on ci.id = a.city_id left join states st on st.id = a.state_id where not a.is_deleted), '[]')
);
SQL
echo "    $(wc -c < "$OUT") bytes"

echo "==> Writing into AvFast.online"
{
  echo "create temp table j (d jsonb); copy j (d) from stdin;"
  sed 's/\\/\\\\/g' "$OUT"
  echo '\.'
  cat deploy/import-ac.sql
} | docker compose -f docker-compose.prod.yml exec -T db psql -U lab -d lab -v ON_ERROR_STOP=1 -q
rm -f "$OUT"
echo "Done."
