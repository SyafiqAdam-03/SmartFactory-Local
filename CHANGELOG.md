# Changelog

All notable changes to this repository are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2026-12-06

First tagged release. Imported from the live IRIV PiControl; the code is the
version that is actually deployed on the device.

### Added

- `backend/` — `server.js`, `routes.js`, `models.js`, `supabase.js`,
  `package.json`, `package-lock.json` and `.env.example`.
- `scripts/` — `demo.sh`, `reset.sh`, `sync.sh`, `resync.js`, `check.sh`,
  `qc.sh`, `adduser.sh`, `deluser.sh`, `user.sh`, `users.sh`.
- `systemd/smart-factory-api.service` — the unit that runs the API.
- `.gitattributes` forcing LF line endings, so the shell scripts survive a
  clone on Windows and still run on the device.

### Security

- `.env` is **not** in this repository. Only `.env.example` with placeholder
  values is committed.
- `server.js.bak`, `deluser.sh.save`, `qc.sh.old` and an editor swap file were
  present on the device and were deliberately excluded.
- The device is not hardened yet; see *Security status* in the README.

### Known issues

- `GET /api/dashboard/vendors` counts failures from `failReasons`, so a
  delivery manually reviewed back to `passed` can still count as failed.
- `yieldPercent` is `null` when a machine reports zero produced.
- QC re-testing is allowed on any delivery, including `released`.
- Registration accepts an empty password.
- Uploads over 5 MB return a 500 rather than a clear 413.
- No rate limit on login; CORS is open; the API is plain HTTP on a LAN.

[Unreleased]: https://github.com/SyafiqAdam-03/smart-factory-local/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/SyafiqAdam-03/smart-factory-local/releases/tag/v1.0.0
