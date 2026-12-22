# Operations and security

[← Back to the README](../README.md)

## Logging

Structured logs with levels `trace < debug < info < warn < error < fatal`.

| Setting | Default | Meaning |
|---|---|---|
| `LOG_LEVEL` | `debug` in dev, `info` in production | Minimum level. |
| `LOG_FORMAT` | `pretty` in dev, `json` in production | Human-readable vs. one JSON object per line. |
| `LOG_DIR` | `./logs` (`/storage/logs` in Docker) | Daily files `app-YYYY-MM-DD.log` (everything) and `error-YYYY-MM-DD.log` (warn and above). Empty disables files. |
| `LOG_RETAIN_DAYS` | `7` | One file per day; older files are deleted. |
| `LOG_DEBUG` | – | e.g. `upload,worker` forces debug output for those scopes only. |

**Level and retention can be changed live in *Admin → Settings → Logs*** (stored in the database and applied to both the web
and worker processes within a minute). Every request is logged with a request id (also returned as `x-request-id`),
method, path, status and duration; errors include `stack` and `cause`. Passwords, tokens, OTPs and API keys are redacted.

## Storage layout

```
STORAGE_ROOT/
  originals/users/<Name>__<uuid8>/   ← original files, byte for byte, never modified
  staging/<upload_id>/data           ← uploads in progress
  thumbnails/<media_id>/{sm,lg}.webp ← disposable derivatives
  packages/<user_id>/NN_<pkg>_vN.zip ← versioned ZIPs
  branding/                          ← landing/login backgrounds (managed in the admin, not in git)
  logs/  temp/
```

Recovery: thumbnails and ZIPs can be deleted and regenerated (admin → rebuild); uploads stuck in `VERIFYING` and jobs stuck
in `RUNNING` are re-queued by the worker. Originals plus the database are the source of truth.

## Security

- Secrets live only in `.env` (git-ignored); CI runs gitleaks. Production refuses placeholder secrets.
- Passwords use argon2id; session tokens are stored only as hashes. Cookies are `HttpOnly; SameSite=Lax; Secure`.
- Mutations require same-origin (CSRF); auth endpoints are rate-limited per client IP (`CF-Connecting-IP`).
- Uploaded files can never run as active content: only passive image/video/audio types render inline; everything else is
  forced to download as `application/octet-stream` under a sandbox CSP. Upload size is capped (`MAX_UPLOAD_BYTES`).
- Physical paths are never exposed and `abs()` blocks path traversal.
- Security headers: `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, COOP, HSTS (production), and a
  baseline CSP (`frame-ancestors`, `base-uri`, `object-src`, `form-action`).
- The admin panel is unreachable from the internet (see [Keep `/admin` private](install.md#keep-admin-private-lan-only)) and the admin
  account cannot upload or appear in metrics.

Report vulnerabilities privately to the repository owner rather than opening a public issue.
