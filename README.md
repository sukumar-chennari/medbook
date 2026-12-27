# MedBook

A medical appointment and pharmacy platform. Portfolio project: **synthetic data only**, no real patients.

Stack: React + TypeScript (Vite), Node.js + Express, MongoDB, Redis + BullMQ, Docker Compose.
Project plan and rules: [CLAUDE.md](CLAUDE.md). Why things were chosen: [docs/DECISIONS.md](docs/DECISIONS.md).

> Status: **Phases 0 to 4 are complete: the booking API, the web app, and reminders with live updates.** The API has register, login, refresh, logout, role guards, Redis rate limits, doctor search, weekly availability, free slots, booking, cancel, reschedule and appointment history lists, plus the admin part (invite doctors, switch them off, every visit, numbers, an audit log), all documented in Swagger. The web app (React) has login, register, a doctor list with a bookable week calendar, a visits page with cancel and reschedule, a weekly hours page for doctors, admin screens (overview, doctors with invite links, all visits), and light and dark themes. Both have automated tests. New in Phase 4: patients get a reminder email one day and one hour before a visit, new doctors get their invite link by email, and a bell in the header tells patients and doctors what changed, at once, over a live connection. Every night three jobs add new free times, repair stuck ones and add missing reminders. Phase 5 (deployment) has started: the live setup, with HTTPS and two copies of the API behind a load balancer, runs on a laptop and in CI. The rented server comes next.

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
- Mailbox: http://localhost:8025 (every email the app sends lands here, and nowhere else)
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

`make seed` also gives every doctor a working week (most: Monday to Friday, 10:00 to 13:00 Indian time) and creates bookable 30 minute slots for the next 4 weeks. Open a doctor's slots with `http://localhost:4000/doctors/<id>/slots` (take the `id` from the search). Slots only exist 4 weeks ahead. The worker adds the newest day every night, together with two small repairs; `make nightly` does the same right now and shows what it changed.

Other commands: `make help` lists them (`logs`, `ps`, `seed`, `nightly`, `test`, `restart`, `down`, `reset`).

After you change API or worker code, run `make restart`. Automatic reload does not work through Docker Desktop's file sharing on a Mac (decision 033).

`make test` runs the API tests inside Docker against the real MongoDB and Redis containers. `npm test` on your own machine uses a temporary MongoDB and skips the tests that need a real Redis. It also runs the web tests, which need no server at all (`npm run test:watch -w @medbook/web` runs them again on every save).

### Without Docker (only for lint, type checks, unit tests)

Needs Node 22 (`.nvmrc`).

```bash
npm install
npm run lint && npm run typecheck && npm test
```

## Layout

```
apps/api      Express API and the worker for reminders and nightly jobs (nothing else talks to Mongo and Redis)
apps/web      React app
infra/        docker-compose files, and the script that starts and updates the live setup
docs/         decision log
```

## Deploy to a server

Coming next in Phase 5: the rented server, the domain, a real certificate, updates from GitHub and backups. What will run there already runs on your own computer.

### Try the live setup on your own computer

```bash
make live
```

```bash
make live-seed
```

Then open https://medbook.localhost. The browser warns you, because this practice certificate is signed by nobody it trusts. Emails land on http://localhost:8026.

```
                        browser
                           |  HTTPS
                    [ Nginx: the only open door ]
                     |          |           |
               the web app   [ api-1 ]   [ api-2 ]      [ worker ]
              (plain files)       \          |           /
                              [ MongoDB ]     [ Redis ]       no way in or out
```

- `make live` again updates it while people use it: one copy of the API after the other, and Nginx never stops (decisions 081 and 082).
- `make live-logs` shows every request and which copy answered (`from=`).
- `make live-down` stops it and keeps the data. It has its own data and passwords (`.env.live`), apart from development.

To see the load balancer work, stop one copy and keep clicking around:

```bash
docker stop medbook-live-api-1-1
```

`make live` brings it back.

## Compliance note

This project uses synthetic data. If it ever handled real patient data, legal requirements would apply (for example India's DPDP Act, and HIPAA for US clients) and it would need a proper review.
