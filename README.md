# Smart Factory — local backend

[![Version](https://img.shields.io/github/v/tag/SyafiqAdam-03/smart-factory-local?label=version&color=0e8a16)](https://github.com/SyafiqAdam-03/smart-factory-local/tags)
[![Node](https://img.shields.io/badge/Node.js-18-339933?logo=node.js&logoColor=white)](#)
[![MongoDB](https://img.shields.io/badge/MongoDB-4.4-47A248?logo=mongodb&logoColor=white)](#)
[![Platform](https://img.shields.io/badge/platform-IRIV%20PiControl%20CM4-blue)](#)

Express API + MongoDB + systemd service running on the IRIV PiControl. This is
the **source of truth** for the **Smart Factory Quality & Inventory
Ecosystem**, a UTHM final-year project (BBN31704 / BBN31804).

> **Part of a three-repository project**
> [`smart-factory-nodered`](https://github.com/SyafiqAdam-03/smart-factory-nodered) ·
> [`smart-factory-local`](https://github.com/SyafiqAdam-03/smart-factory-local) ·
> [`smart-factory-cloud`](https://github.com/SyafiqAdam-03/smart-factory-cloud)

```text
Node-RED  ->  this API (:4000)  ->  MongoDB (main)  ->  Supabase (copy)
              mobile app / web dashboard talk to this API only
```

## System architecture

![System architecture](docs/workflow.svg)

The end-to-end workflow, including the quality gate, the photo upload path and
the role matrix, is in [docs/WORKFLOW.md](docs/WORKFLOW.md).

## Requirements

- Debian 11 aarch64 (IRIV PiControl CM4), Node.js 18, Docker 20.10
- MongoDB container `mongo`, image `mongo:4.4.18`
  (newer images may not run on this CPU), port `127.0.0.1:27017` only
- A Supabase project with the tables from `smart-factory-cloud`
  (optional — the API runs local-only if Supabase is not configured)

## Files

| File | Purpose |
|---|---|
| `server.js` | Express app, CORS, JSON body, `GET /api/health`, error handler |
| `routes.js` | all endpoints, JWT auth, role checks, quality gate, audit log |
| `models.js` | Mongoose schemas; unique keys; append-only AuditLog |
| `supabase.js` | cloud copy + photo upload; never throws |
| `package.json` | dependencies |
| `.env` | **secrets — never committed** (see `.env.example`) |
| `scripts/` | demo / reset / sync / user helpers |
| `systemd/smart-factory-api.service` | service unit |
| `docs/WORKFLOW.md` | end-to-end workflow, quality gate and role matrix (Mermaid) |
| `docs/workflow.svg` | one-page architecture diagram for reports and slides |

## Setup

```bash
cd ~/smart-factory/backend
cp .env.example .env        # then fill in the values
npm install
node server.js              # first run, to see errors in the console
```

Then install the service:

```bash
sudo cp systemd/smart-factory-api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now smart-factory-api
sudo systemctl status smart-factory-api --no-pager | head -4
```

After any `.env` or code change:

```bash
sudo systemctl restart smart-factory-api
journalctl -u smart-factory-api -n 6 --no-pager
```

Health check:

```bash
curl -s localhost:4000/api/health
# {"ok":true,"service":"iriv-smart-factory-api"}
```

## Environment variables

Names only. Values live in `.env` on the device and are never committed.

| Key | Meaning |
|---|---|
| `PORT` | API port, normally 4000 |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/smartfactory` |
| `JWT_SECRET` | signing key for login tokens (12 h) |
| `NODERED_API_KEY` | shared key for Node-RED writes |
| `ADMIN_KEY` | lets `adduser.sh` create privileged accounts |
| `SUPABASE_URL` | cloud project URL |
| `SUPABASE_SERVICE_KEY` | legacy `service_role` key (starts with `eyJ`) |
| `SUPABASE_BUCKET` | photo bucket, normally `defect-photos` |

## API in one screen

All paths under `/api`. Errors are `{"error":"..."}` with 400/401/403/404.

- `POST /auth/register`, `POST /auth/login` -> `{token, role, name}`
- `GET /deliveries?status=`, `PATCH /deliveries/:id`, `PATCH /deliveries/:id/qc`
- `GET /production?machineId=`, `GET /inventory`
- `POST /upload` (photo), `POST /inspections`, `GET /inspections?serial=`
- `GET /trace/:id`
- `GET /dashboard/summary`, `/dashboard/yield`, `/dashboard/vendors`
- `GET /audit` (manager), `POST /sync/retry` (manager)
- Node-RED only: `POST /deliveries`, `/production`, `/inventory` with `x-api-key`

Roles: `operator` (read), `inspector` (+ QC, review, photos),
`manager` (everything).

Quality gate (placeholder limits in `routes.js`, `LIMITS`):
HDD quarantined if `badSectorCount > 0`; SSD if `thermalPeakC > 70` or
`throttleEvents > 0`. No test data means `pending`. The server decides
the status — clients never send it for QC.

## Scripts

| Script | Does |
|---|---|
| `demo.sh` | load the fixed demo scenario (run once per reset) |
| `reset.sh` | delete all test data in Mongo, keep users |
| `sync.sh` | re-push unsynced records to Supabase (asks manager password) |
| `resync.js` | mark everything `synced:false` (native collection, bypasses immutability) |
| `check.sh` | count unsynced records |
| `qc.sh N` | QC test on DLV-8003 with N bad sectors |
| `adduser.sh "Name" email role` | create an account (reads `ADMIN_KEY` from `.env`) |
| `deluser.sh email` | delete an account (no confirmation — be careful) |
| `users.sh` | list accounts |

## Backup

```bash
docker exec mongo mongodump --db smartfactory --archive=/tmp/sf.archive --gzip
docker cp mongo:/tmp/sf.archive ~/backups/sf-$(date +%F).archive.gz
```

## Security status (not hardened yet)

- The `pi` password may still be the default.
- `JWT_SECRET`, `ADMIN_KEY` and `NODERED_API_KEY` are still example values.
- Registration without the admin key still creates read-only operators.
- Login has no rate limit; the API is plain HTTP on a LAN.
- The Node-RED editor has no login.

Do not expose this API or port 1880 to the internet. Do not commit `.env`.

## Known issues

- `/dashboard/vendors` counts "failed" by `failReasons`, so a delivery
  manually reviewed to `passed` can still count as failed there.
- `yieldPercent` is `null` when a machine reports 0 produced.
- QC re-testing is allowed on any delivery, including `released`.
- Supabase is a copy only; rows have gone missing before and were fixed
  with `resync.js` + `sync.sh`.

## Versioning

Releases are tagged `vMAJOR.MINOR.PATCH`; the history is in
[CHANGELOG.md](CHANGELOG.md).
