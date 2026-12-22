# Wedding Photos

**A private, self-hosted album where every guest uploads their original, full-quality photos and videos.**

[![ci](https://github.com/apinheiro99/wedding/actions/workflows/ci.yml/badge.svg)](https://github.com/apinheiro99/wedding/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-15-000000?logo=nextdotjs)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-queue%20%2B%20state-4169E1?logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

Messaging apps shrink wedding photos, and public clouds hand them to someone else. This app keeps the originals at home
(Docker, PostgreSQL and a NAS), reachable from anywhere through a Cloudflare Tunnel with **no open router ports**.
It was built for a real wedding.

> The interface is in Brazilian Portuguese. Code, docs and logs are in English.

## What guests and hosts get

- One family login, no sign-up and no e-mail; the guest's name is asked on the first upload.
- Uploads of large videos that resume after the phone loses signal.
- A shared gallery, multi-select download and versioned ZIP packages per person.
- An admin panel (LAN only) for moderation, metrics, background jobs, branding and settings.

## Engineering highlights

| Problem | Solution |
|---|---|
| Flaky mobile networks and the proxy's request body limit | Resumable chunked uploads (tus-style `PATCH` + `Upload-Offset`), streamed to disk |
| The same photo sent by several people | Global SHA-256 de-duplication: hashed in a Web Worker, re-verified by the server |
| Slow media processing | Background worker on a PostgreSQL queue (`FOR UPDATE SKIP LOCKED`): thumbnails, HEIC, video probing, ZIPs, digests |
| Untrusted files from the internet | Only passive media renders inline; everything else downloads under a sandbox CSP |
| Admin panel on a public domain | Refused when the request arrives from the internet; optional shared-secret header |
| Running it at home, unattended | Migrations under an advisory lock, `/health` and `/ready`, structured logs with request ids and redaction |

## Architecture

```mermaid
flowchart LR
  G[Guests] -->|HTTPS| CF[Cloudflare Tunnel]
  CF --> W[web<br/>Next.js UI + API]
  W --> PG[(PostgreSQL<br/>metadata + job queue)]
  W --> FS[(Storage / NAS<br/>originals, thumbnails, ZIPs)]
  WK[worker] --> PG
  WK --> FS
```

`web` and `worker` are two containers built from one image.

## Quick start

```bash
git clone https://github.com/apinheiro99/wedding && cd wedding
cp .env.example .env      # PostgreSQL, SESSION_SECRET, bootstrap passwords
npm install
npm run dev               # http://localhost:3000, creates and migrates the database
npm run worker:dev        # background jobs, second terminal
```

Production: `STORAGE_HOST_PATH=/path/to/photos docker compose up -d --build`.

## Quality

Unit, integration (against a real PostgreSQL) and end-to-end (Playwright) tests. CI runs secret scanning (gitleaks),
type checking, tests, the production build and the Docker image build.

## Documentation

- [Installation guide](docs/install.md): domain, Cloudflare, e-mail, production checklist, and a prompt to let an AI assistant install it.
- [Operations and security](docs/operations.md): logging, storage layout, recovery, security model.
- [Technical specification](casamento_fotos_especificacao_tecnica_v1.0.md) (Portuguese).
