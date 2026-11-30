# MedBook

A medical appointment and pharmacy platform. Portfolio project: **synthetic data only**, no real patients.

Stack: React + TypeScript (Vite), Node.js + Express, MongoDB, Redis + BullMQ, Docker Compose.
Project plan and rules: [CLAUDE.md](CLAUDE.md). Why things were chosen: [docs/DECISIONS.md](docs/DECISIONS.md).

> Status: **Phase 1 (auth) in progress**. The API has `/health`, register, login, refresh, logout, `/auth/me`, role guards and Swagger docs. Register, login and refresh are rate limited per IP with Redis. **Phase 2 (doctors and booking)** has started: doctor search is in. Worker and web are placeholders.

## Run locally in 5 minutes

You only need [Docker Desktop](https://www.docker.com/products/docker-desktop/) and `make`.

```bash
cp .env.example .env
```

```bash
make up
```

Then open:

- Web: http://localhost:5173
- API health: http://localhost:4000/health (expect `"status": "ok"`)
- API docs (Swagger): http://localhost:4000/docs/ (how it works: [docs/SWAGGER_GUIDE.md](docs/SWAGGER_GUIDE.md))
- Mongo browser: http://localhost:8081 (login from `.env`)

### Fake data to play with

```bash
make seed
```

This creates 1 admin, 8 doctors and 3 patients. It is safe to run again. Every account uses the password `seed-password-123` (development only; the script refuses to run in production).

| Account                    | Role                |
| -------------------------- | ------------------- |
| `admin@example.com`        | admin               |
| `anika.rao@example.com`    | doctor (cardiology) |
| `asha.patient@example.com` | patient             |

Try it: http://localhost:4000/doctors?q=cardio

Other commands: `make help` lists them (`logs`, `ps`, `seed`, `test`, `restart`, `down`, `reset`).

After you change API or worker code, run `make restart`. Automatic reload does not work through Docker Desktop's file sharing on a Mac (decision 033).

`make test` runs all tests inside Docker against the real MongoDB and Redis containers. `npm test` on your own machine uses a temporary MongoDB and skips the tests that need a real Redis.

### Without Docker (only for lint, type checks, unit tests)

Needs Node 22 (`.nvmrc`).

```bash
npm install
npm run lint && npm run typecheck && npm test
```

## Layout

```
apps/api      Express API (the only thing that talks to Mongo and Redis)
apps/worker   BullMQ worker (reminders and emails, from Phase 4)
apps/web      React app
infra/        docker-compose files
docs/         decision log
```

## Deploy to a server

Coming in Phase 5 (VPS, DNS, Nginx, Let's Encrypt, CI/CD, backups).

## Compliance note

This project uses synthetic data. If it ever handled real patient data, legal requirements would apply (for example India's DPDP Act, and HIPAA for US clients) and it would need a proper review.
