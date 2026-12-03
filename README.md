# AvFast.online — site labour management

For construction sites where work is given to labour agencies: worker register with photo and Aadhaar,
the Surat **police verification form** printed from the system, attendance from the **eSSL face machines**
and from a supervisor's **mobile (face match + GPS)**, worked hours, and **payouts** to agencies or workers
with weekly / monthly / yearly reports.

Live: https://avfast.online · masters first copied from https://avfast.in (AccountBook).

## Stack
pnpm workspace · Fastify 5 + postgres.js + PostgreSQL 16 · React 18 + Vite + TanStack Query + Tailwind (Fluent theme from AskForBooking) · Docker.

```
packages/shared   attendance maths (calcDays, payFor), ADMS parser, roles, dates   ← unit tests
apps/api          REST /api/*, eSSL ADMS /iclock/*, migrations/*.sql             ← integration tests
apps/web          mobile-first PWA
deploy/           first-setup.sh, nginx, deploy/auto-deploy/backup, import-ac.sh
```

## Run locally
```bash
pnpm install
docker run -d --name lab-db -e POSTGRES_USER=lab -e POSTGRES_PASSWORD=lab -e POSTGRES_DB=lab -p 5432:5432 postgres:16-alpine
cp apps/api/.env.example apps/api/.env
pnpm db:migrate              # applies migrations, creates admin / Admin@1234
pnpm dev                     # web http://localhost:5173
pnpm test                    # attendance + ADMS unit tests
```

## How the pieces work
- **Hours**: punches of a worker on a work date (day changes at 04:00 for night shifts) are paired IN/OUT; repeat scans within 2 min are ignored; an odd last punch = "missing OUT" (supervisor fixes it). A manual hours entry for a day replaces the computed hours.
- **Pay**: worker `rate_type` hour → hours × rate; day → present days × rate. `pay_to` agency → included in the agency bill; worker → paid directly. Lumpsum agencies are paid by work bills. Balance = earned + bills − advances − payments for the period.
- **eSSL devices** (ADMS push): device menu → Cloud Server Settings → ADMS, domain `avfast.online`, port 80. Unknown serial numbers register themselves; admin assigns the site. Punches link to workers by **Device ID**; IDs not yet given to a worker are kept and linked later.
- **Mobile face attendance**: face-api (TFJS) from jsDelivr runs on the phone; the server stores a 128-number descriptor per worker, the selfie, GPS and distance from the site.
- **Police form**: `/workers/:id/police-form` (A4, Gujarati + English, with/without photo, optional Aadhaar copies); bulk from Police verification.

## Deploy
Server = avfast.in VPS (89.116.122.175), stack on 127.0.0.1:8097 behind host nginx. First time: run `deploy/server-setup.bat` on Windows (or on the server `curl -fsSL https://raw.githubusercontent.com/dhadukmanish/avFast.online/main/deploy/first-setup.sh | bash`), then `bash /opt/avfast-online/deploy/import-ac.sh`. After that every push to `main` deploys itself within 5 minutes (cron).
Needs DNS: `avfast.online` (and `www`) A record → 89.116.122.175.
