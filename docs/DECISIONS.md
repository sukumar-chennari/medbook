# Decisions log

What we chose, why, and the alternative we rejected. Add an entry for every real decision.

## 001. npm workspaces for the monorepo

- **Chose:** npm workspaces (`apps/api`, `apps/worker`, `apps/web`), one root `package-lock.json`. (`apps/worker` moved into `apps/api` in Phase 4, see decision 069.)
- **Why:** nothing extra to install or learn; the same `npm` commands work everywhere.
- **Rejected:** pnpm workspaces (faster, stricter, but one more tool); Turborepo (build caching we do not need yet).

## 002. TypeScript 6.0, not 7.x

- **Chose:** `typescript ~6.0.3`.
- **Why:** on 2026-11-20 the latest TypeScript is 7.0.2, but `ts-jest` supports `<7` and `typescript-eslint` supports `<6.1`. Using 7 would break tests and linting.
- **Revisit:** when both tools declare TypeScript 7 support.

## 003. Dependency injection for health checks

- **Chose:** `createApp({ logger, corsOrigin, healthChecks })` takes its dependencies as arguments.
- **Why:** tests pass in fake checks (always up, always down, throws), so they need no database or Redis.
- **Rejected:** importing the Mongo and Redis clients directly inside the route (needs real services in every test).

## 004. No `dotenv` package

- **Chose:** Docker Compose injects environment variables into each container. The app validates them with Zod at startup (`apps/api/src/config/env.ts`).
- **Why:** one fewer dependency; a missing variable stops the server at once with a clear message.

## 005. All development runs inside Docker

- **Chose:** `make up` runs api, worker, web, Mongo, Redis and mongo-express in containers. Source folders are bind-mounted for live reload.
- **Why:** a fresh machine with only Docker works, which is the "blueprint" goal. Mongo/Redis hostnames are Docker service names.
- **Trade-off:** slower first build. Tests and lint also run on the host with plain Node.

## 006. Ports bound to 127.0.0.1

- **Chose:** every published dev port is `127.0.0.1:PORT:PORT`.
- **Why:** databases are reachable from this laptop only, not from other devices on the same Wi-Fi.

## 007. S3-compatible storage: OPEN, not decided

- **Problem:** the brief says MinIO, but the `minio/minio` image no longer exists on Docker Hub (404 on 2026-11-20) and the community project stopped publishing images.
- **Options:** (a) RustFS (S3-compatible, actively published), (b) Garage (lightweight, S3-compatible), (c) SeaweedFS, (d) skip local S3 and use a free cloud bucket for dev.
- **Needed by:** Phase 6 (prescription uploads). Nothing in Phase 0 to 5 depends on it.
- **Status:** the compose file has a TODO placeholder.

## 008. Worker health check uses a heartbeat file

- **Chose:** the worker touches `/tmp/worker-healthy` every 15s while Redis answers; Docker checks the file is under 60s old.
- **Why:** the worker has no HTTP port, so there is nothing to call. A stale file means "Redis is unreachable or the process is stuck".

## 009. argon2 for password hashing

- **Chose:** `argon2` (argon2id).
- **Why:** current best practice, memory-hard (expensive for attackers with GPUs), no 72-byte password limit like bcrypt.
- **Rejected:** `bcrypt` (older, 72-byte limit); `bcryptjs` (pure JS, slower).
- **Untested:** the Docker (Alpine) install of argon2's prebuilt binary. Verify with `make up` once Docker is set up.

## 010. In-memory MongoDB for tests

- **Chose:** `mongodb-memory-server` starts a real temporary `mongod` per test run (binary cached after the first download).
- **Why:** tests run without Docker and start from an empty database. It is a real MongoDB, so unique indexes and atomic updates (the double-booking test in Phase 2) behave truly.
- **Quirk:** the MongoDB driver loads Node's `os` with a dynamic `import()`, which Jest's sandbox cannot do, so the driver sent an empty handshake and the server rejected it. `tests/helpers/db.ts` passes `runtimeAdapters: { os }` to fix it. Tests only, not production code.
- **Not covered:** Redis-based tests (rate limiter) need a real Redis; they come after Docker works.

## 011. JWT secret validated at startup (the second secret was dropped, see 015)

- **Chose:** separate `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`, each at least 32 characters, checked by Zod when the API starts.
- **Why:** leaking one does not compromise the other, and a weak secret stops the server instead of silently weakening security.

## 012. Register: let the database decide on duplicate emails

- **Chose:** try to save, and turn MongoDB's duplicate-key error (code 11000) into a 409 `EMAIL_TAKEN`.
- **Why:** "check if the email exists, then save" leaves a gap where two simultaneous requests both pass the check. The unique index has no gap. A test fires two registrations at once and expects exactly one 201 and one 409.
- **Trade-off:** a 409 tells a stranger whether an email is registered (user enumeration). Accepted for friendlier sign-up; login errors will stay vague, and rate limiting (Redis) will slow guessing.

## 013. One error shape for the whole API

- **Chose:** every error is `{ "error": { "code", "message", "details?" } }`, built in `middleware/error-handler.ts` from `ZodError`, `AppError` or unknown errors.
- **Why:** the web app can switch on `code`, validation errors name fields but never echo values (a value could be a password), and unknown errors return a generic 500 while the real cause goes to the logs.

## 014. Role is never read from the client

- **Chose:** the register schema has no `role` field. Zod drops unknown keys, and the model default (`patient`) applies. Doctors and admins will be created by an admin or the seed script.
- **Why:** prevents privilege escalation. A test sends `role: "admin"` and expects a patient.

## 015. Refresh tokens are random values stored hashed in MongoDB (not JWTs, not Redis)

- **Chose:** the refresh token is 32 random bytes. We store its SHA-256 hash in a `refreshtokens` collection (with `userId`, `family`, `expiresAt`, `revokedAt`). A TTL index deletes expired ones automatically. This replaces the second secret from decision 011, so `JWT_REFRESH_SECRET` was removed.
- **Why:** validity is decided by a database lookup anyway (we need it for rotation and logout), so signing adds nothing. A random token cannot be forged, and a leaked database holds only hashes. Mongo is durable, so a Redis restart cannot log everyone out or un-revoke tokens, and it needs no Docker to test.
- **Rejected:** a refresh JWT (extra secret and more to explain for no gain); Redis as the store (the brief allows it, but Redis becomes a dependency of login, and we cannot test it yet). Redis stays for rate limiting, and can be revisited for a fast revoked-token check.
- **Why SHA-256 and not argon2:** the token is long and random, so there is nothing to brute-force. Slow hashing is for human-chosen passwords.

## 016. Login errors are deliberately vague and equally slow

- **Chose:** "no such email" and "wrong password" return the identical 401 `INVALID_CREDENTIALS`, and the server always runs one argon2 check (against a throwaway hash when the email is unknown).
- **Why:** identical messages stop an attacker learning which emails exist, and equal timing stops them learning it by stopwatch. Registration still reveals duplicates (decision 012), a known trade-off.

## 017. Cookie and token delivery

- **Chose:** access token in the JSON body (kept in memory by the web app, sent as `Authorization: Bearer`); refresh token only in an `httpOnly`, `SameSite=Strict`, `Path=/auth` cookie, `Secure` in production.
- **Why:** an XSS bug cannot read the refresh token, other sites cannot trigger it, and the browser does not send it on ordinary API calls.

## 018. Refresh rotation with reuse detection

- **Chose:** every refresh token works once. `/auth/refresh` claims it with a single atomic `findOneAndUpdate` (unused and unexpired, mark used), then issues a new token in the same family. If a token that was already used comes back, the whole family is cancelled.
- **Why:** a real user always holds the newest token, so an old one reappearing means a copy exists. Cancelling the family cuts the thief off (and logs the real user out, who just logs in again). The atomic claim means two simultaneous requests with the same token cannot both win.
- **Known trade-off:** two browser tabs refreshing in the same instant look like reuse and log the user out. The web app (Phase 3) should refresh from one place. A short "grace window" could be added later if it hurts in practice.
- **Role and deletion take effect at refresh:** the user is re-read from the database, so a role change or deleted account applies within one access-token lifetime (15 min).
- **TODO (audit log phase):** record reuse detection as a security event. Today it is silent.

## 019. Logout always answers 204

- **Chose:** logout cancels the token's family and clears the cookie, and succeeds even with no cookie or an unknown token.
- **Why:** it never reveals whether a token was real, and repeating it is harmless.
- **Limit to remember:** the current access token still works until it expires (up to 15 min). That is the price of stateless access tokens, and why they are short.

## 020. Retry when the in-memory MongoDB picks a busy port

- **Chose:** `startTestDb` retries up to 5 times.
- **Why:** parallel test files each start a temporary mongod and occasionally pick the same random port ("Port already in use"). It failed once in a full run, and passed 5 runs in a row after the fix.

## 021. Access tokens are checked by signature and expiry only, with the algorithm pinned

- **Chose:** `authenticate` verifies the JWT with `algorithms: ['HS256']`, then checks that `sub` is a string and `role` is one of our roles. No database lookup per request.
- **Why:** this is what makes access tokens fast and the API stateless. Pinning the algorithm blocks "alg: none" and algorithm-swap forgeries; tests cover both, plus a tampered payload and a foreign secret.
- **Trade-off:** the role inside a token can be up to 15 minutes old (see 018), and a logged-out user's access token works until it expires (see 019). A Redis denylist checked per request would give instant revocation, at the cost of one lookup per request. Not needed yet.

## 022. 401 vs 403, and a separate TOKEN_EXPIRED code

- **Chose:** 401 means "we don't know who you are" (no, bad or expired token); 403 means "we know who you are and this is not allowed". Expiry returns `TOKEN_EXPIRED`, other token problems `INVALID_TOKEN`.
- **Why:** the web app must react differently: on `TOKEN_EXPIRED` it silently calls `/auth/refresh` and retries; on `INVALID_TOKEN` or 403 it does not.

## 023. requireRole fails closed

- **Chose:** `requireRole` answers 401 if `req.user` is missing, instead of passing the request on.
- **Why:** if a developer forgets `authenticate` before it, the door stays locked instead of silently open. A test covers it.
- **Not done yet:** ownership checks ("a patient can only read their own appointments") arrive with appointments in Phase 2.

## 024. Swagger/OpenAPI docs generated from the Zod schemas

- **Chose:** an OpenAPI 3.0.3 document built in `src/docs/openapi.ts`, served as JSON at `/openapi.json` and as Swagger UI (`swagger-ui-express`) at `/docs`. Request bodies are generated with `z.toJSONSchema()` from the same Zod schemas the API validates with (rules, descriptions and examples come from `.meta()`). Paths and responses are written by hand.
- **Why:** one source of truth for input rules, so docs cannot say "8 characters" while the code says 10. It also satisfies the brief's "publish an OpenAPI spec" so the AI agent (Phase 7) can read the API.
- **Guard against drift:** `tests/docs.test.ts` fails if the spec is not valid OpenAPI, if a real route is missing from the docs, or if the docs list a route that does not exist. A new endpoint without docs fails CI.
- **Rejected:** hand-written JSON/YAML only (drifts quickly); `swagger-jsdoc` comments (scatters the docs across route files); `zod-to-openapi` style libraries (another dependency, now that Zod 4 ships `toJSONSchema`).
- **Details:** Helmet's `upgrade-insecure-requests` directive is dropped for `/docs` only, since some browsers then fail to load the page over http://localhost. The test validator is `@apidevtools/swagger-parser` 10.x, because 13.x is ESM-only and Jest on Node 22 cannot load it.
- **Open question:** `/docs` is public, also in production. That is normal for a portfolio API and helps recruiters, but could be switched off by an environment flag if the API ever holds real data.

## 025. Tests use the real mongo container inside Docker, a temporary MongoDB outside

- **Found on the first `make up`:** `make test` failed 42 tests inside the container with "There is no official build of MongoDB for Alpine", so `mongodb-memory-server` cannot run in our Alpine images.
- **Chose:** if `TEST_MONGO_URI` is set (only the api service in `docker-compose.yml` sets it), each test file connects to the real `mongo` container using its own random database `medbook_test_xxxxxxxx` and drops it at the end. Without it (on a Mac without Docker, and in GitHub Actions), tests use the temporary in-memory MongoDB as before. The helper only ever drops a database whose name starts with `medbook_test_`, never the app database.
- **Why:** both ways run the same 73 tests against a real MongoDB. Inside Docker this is also closer to production.
- **Rejected:** switching every image from Alpine to Debian (bigger images, only to suit a test tool); skipping database tests in Docker (hides bugs).

## 026. Lesson from the first `make up`: test health checks inside the container

- **Found:** the mongo-express health check used `wget --user/--password`, which this image's minimal `wget` does not support, so Docker marked a working service "unhealthy". Fixed by sending the login as an `Authorization: Basic` header. YAML also needed a block string, because a plain `: ` in text is read as a key/value pair.
- **Rule:** when a health check is new or changed, run it by hand with `docker exec <container> sh -c '...'` before trusting it.

## 027. Rate limiting: a fixed-window counter in Redis, increment and expiry in one Lua script

- **Chose:** per visitor and per endpoint, a Redis counter `rl:<name>:<ip>`. The first hit sets the expiry; later hits only add 1. `INCR` + `PEXPIRE` + `PTTL` run in one Lua script (`src/lib/rate-limit-store.ts`), which Redis executes atomically. Past the limit: 429 `RATE_LIMITED` with `Retry-After`, plus `RateLimit-Limit/Remaining/Reset` headers on every limited response.
- **Why:** as two separate commands, a crash or interleaved request between `INCR` and `EXPIRE` can leave a counter with no expiry, blocking that visitor forever. The script also has a safety net that repairs a counter without expiry (tested).
- **Known weakness of a fixed window:** a visitor can use the full limit at the end of one window and again at the start of the next, so up to 2x the limit across a boundary. Acceptable for login at 5 per minute. A sliding window (sorted set) fixes it at more cost and complexity.
- **Rejected:** `express-rate-limit` + `rate-limit-redis` (one fewer thing to learn, but hides the part we need to explain); `INCR` then `EXPIRE` as two calls (race above).
- **Blocked requests are cheap:** the limiter runs before the route, so a blocked login never reaches argon2 or the database (a test proves it).

## 028. The limits (in `src/config/rate-limits.ts`)

| Endpoint | Limit            | Reasoning                                                             |
| -------- | ---------------- | --------------------------------------------------------------------- |
| login    | 5 / minute / IP  | The brief. Normal people mistype twice. Counts successful logins too. |
| register | 10 / hour / IP   | Slows mass fake sign-ups.                                             |
| refresh  | 30 / minute / IP | The web app refreshes about every 15 minutes.                         |

- **Per IP only.** An attacker with many IPs (a botnet) trying one victim's account is not stopped. A second limiter per account would stop it but lets an attacker lock a victim out on purpose. Not done yet.
- **IPv6:** one person can own a whole /64 of addresses, so IPv6 attackers get many "IPs". Not handled yet (the fix is to count by /64).

## 029. If Redis is down, the limiter FAILS OPEN

- **Chose:** if the store throws, or does not answer within 500 ms, the request goes through and an error is logged (`rate limiter unavailable`). `/health` still reports redis down (503).
- **Why:** the alternative (fail closed) turns a Redis outage into a total login outage, which is worse than temporarily losing brute-force protection. Interview answer: "availability over protection for login, with loud logging so we notice."
- **Verified live:** with the redis container stopped, a login worked and `/health` said `redis: down`.
- **Trade-off to remember:** during an outage an attacker could guess passwords unthrottled. argon2's slowness is the remaining defence.

## 030. The limiter has its own Redis connection with no offline queue

- **Found by experiment:** with the shared connection, a login made while Redis was down waited the full 500 ms timeout, and the command stayed in ioredis's offline queue and was applied when Redis came back (a counter showed 11 instead of 9).
- **Chose:** a second connection with `enableOfflineQueue: false` for the limiter. After the fix: outage logins answer in 0.07 to 0.17 s, 0 counters replayed, counting resumes at once. (Health checks and future caching keep the normal connection.)

## 031. `TRUST_PROXY_HOPS` must be exact

- **Chose:** `TRUST_PROXY_HOPS` (default 0) sets Express's `trust proxy` to that number. Production behind Nginx will set 1 (Phase 5).
- **Why:** the limiter blames `req.ip`. With 0 behind a proxy, every user shares the proxy's IP, so one bad visitor blocks everybody. With too many hops (or `true`), an attacker can invent `X-Forwarded-For` and dodge the limit. A test proves that a faked header is ignored when no proxy is trusted.

## 032. How the limiter is tested

- **Logic** (limit, headers, reset, separate counters, IP handling, fail open): `tests/rate-limit.test.ts` with an in-memory fake store and a clock the test controls. Fast, no Redis.
- **Real Redis behaviour** (atomic counting under 50 simultaneous hits, expiry, the stuck-counter repair): `tests/rate-limit.redis.test.ts`. It needs `TEST_REDIS_URL`, set by `docker-compose.yml` (database 15) and by the CI workflow (a Redis service). On a laptop without Redis the file is skipped, so a plain `npm test` there shows 6 skipped tests.
- **On the real routes** (6th login blocked even with the right password, no hashing when blocked, per-route independence): `tests/auth.ratelimit.test.ts`.

## 033. Known issue: live reload does not work in Docker on this Mac

- **Found:** after editing `src/index.ts` the container saw the new file, but `tsx watch` never restarted the API (uptime kept growing). File-change events do not pass through Docker Desktop's file sharing here.
- **Workaround:** `make restart` (restarts api and worker, which load the mounted source). `make up` also rebuilds.
- **Possible fix later:** a polling watcher (for example `nodemon --legacy-watch`). It adds a dev dependency, so it needs a decision first.

## 034. Phase 2 choices (agreed with Sukumar)

- **Slot length:** a fixed 30 minutes for every doctor. Simplest to build and to explain; per-doctor lengths can come later.
- **When slots exist:** generated ahead of time for the next 4 weeks. The unique index on (doctorId, start) protects against duplicates. (Built in step 2b.)
- **Time zones:** all times stored in UTC, shown to people in Asia/Kolkata. (Built from step 2b on.)
- **Pull requests:** one branch per step, made from the latest `main`, PR target `main`. No more stacking (see the stacked PR mix-up after Phase 1).

## 035. A doctor's id is their user account id

- **Chose:** `GET /doctors/:id` and the `id` in search results is the doctor's **user** id. The profile has its own `_id` that is never exposed.
- **Why:** slots and appointments will store the same doctor id, so there is exactly one kind of doctor id and no confusion between "user id" and "profile id". The profile's `userId` is unique, so a doctor has at most one profile.

## 036. The doctor's name is copied into the profile (denormalized)

- **Chose:** `DoctorProfile.name` is a copy of `User.name`, so searching and sorting doctors reads one collection.
- **Why:** in MongoDB you model for how the data is read. The alternative is joining users and profiles (`$lookup`) on every search, which is slower and harder to page through.
- **Cost:** the copy can go stale if a user's name changes. Names change rarely and only an admin will change a doctor's, and that code must update both (to be done with the admin features).
- **Interview angle:** this is a place where PostgreSQL would simply `JOIN` and avoid the duplication, so it is a fair "where would you choose SQL instead" example. See also the brief's question about why MongoDB here.

## 037. Doctor search: escaped "contains" matching, capped and stably paged

- **Chose:** `q` matches the name OR the speciality (case-insensitive, anywhere in the text); `speciality` narrows further. The text is regex-escaped before it reaches MongoDB. `limit` is capped at 50. Results sort by `name` then `_id`, so pages never repeat or skip a doctor.
- **Why escaped:** unescaped, `(` crashes the query and `(a+)+$` can freeze it (regex denial of service). Tests send both. Query values must be plain strings or numbers (Zod), so `q[$ne]=x` style operator tricks never reach the database.
- **Known limit:** a case-insensitive "contains" regex cannot use an index, so every search scans the profiles. Fine for hundreds of doctors. If the directory grows into the tens of thousands, move to a text index or Atlas Search.
- **Not yet:** caching the list in Redis (a brief item) comes in its own step.

## 038. Browsing doctors is public, with its own rate limit

- **Chose:** `GET /doctors` and `GET /doctors/:id` need no login (like a clinic noticeboard) and show only name, speciality, bio and fee. Never the doctor's email. A new limiter, `search`, allows 60 requests per minute per IP, to stop scrapers copying the whole list.

## 039. Seed data: synthetic, repeatable, refuses production

- **Chose:** `make seed` creates 1 admin, 8 doctors (with profiles) and 3 patients, all with `@example.com` emails (a reserved domain no real person can own), and one shared development password written in the script. Running it again creates nothing and never overwrites later edits. `assertSeedAllowed` makes it refuse when `NODE_ENV` is `production`, so a well-known password can never reach a real server.
- **Why:** the brief requires synthetic data only, and a repeatable seed is what makes `make up` + `make seed` give anyone a working demo.

## 040. Consultation fee is a whole number of rupees

- **Chose:** `consultationFee` is an integer (rupees), validated to be a whole number of at least 0.
- **Why:** money must never be a decimal, because computers store decimals in binary and they drift. Whole numbers are exact. When real payments are added, conversion to paise happens at the payment boundary.

## 041. Time: store UTC, think in Indian time, with one fixed offset

- **Chose:** every moment in the database is UTC. The clinic works in Indian time (IST, always UTC+5:30, no daylight saving), and `src/lib/clinic-time.ts` is the only place that converts. "Monday 10:00" means 10:00 in India.
- **Why:** at 19:00 UTC on a Sunday it is already 00:30 on Monday in India. A doctor who works Mondays must get slots by the Indian date, or slots land on the wrong day. A test uses exactly that moment.
- **Limit:** a fixed +5:30 offset is correct for India only. A clinic in another time zone, or one with daylight saving, needs a real time-zone library (`Intl` or Luxon) and a time zone per doctor.

## 042. Weekly availability: day-of-week windows in clinic time on the doctor profile

- **Chose:** `weeklyAvailability` is a list of `{ dayOfWeek (0 = Sunday), startTime, endTime }` windows, clock times on the hour or half hour, at most 21 windows. Windows on one day may touch (10 to 12, 12 to 13) but not overlap. The doctor saves the whole week at once (`PUT /doctors/me/availability`).
- **Why:** it matches how doctors think ("Mondays 10 to 1"), and whole-week replacement avoids half-updated states. A slot must fit completely inside a window.
- **Not yet:** holidays or leave on specific dates (a doctor can block slots later), and different breaks per week.

## 043. Slot generation is repeatable and race-safe

- **Chose:** slots are made by `bulkWrite` with `upsert` and `$setOnInsert` on the unique `(doctorId, start)` index. A slot that already exists is left exactly as it is, so re-running never duplicates anything and never resets a booked slot. If two runs collide, the unique index lets one win and the other's duplicate-key errors are ignored.
- **Why:** same lesson as the unique email and the booking race: let the database enforce uniqueness instead of "check, then insert". Tests run generation twice, and twice at the same instant.
- **Pure planning:** `planSlots()` has no database and no clock of its own (the time is passed in), so it is tested exhaustively and quickly.

## 044. Changing the week replaces future FREE slots only

- **Chose:** when a doctor saves a new week, future `free` slots are deleted and re-made. `booked` and `blocked` slots, and all past slots, are never touched.
- **Why:** a patient may already hold a booked slot, so a schedule change must never silently cancel it. Booked slots outside the new week stay until the appointment is cancelled or completed.
- **Race with booking:** a patient booking at the same instant is still safe. Booking will be one atomic "change this slot from free to booked", so either the booking wins first (the slot is `booked`, not deleted) or the delete wins first (the booking fails cleanly because the slot is gone).

## 045. Slots exist 4 weeks ahead and must be topped up

- **Chose:** `BOOKING_HORIZON_DAYS = 28`. Slots are made when a doctor saves a week, by `make seed`, and every night by a job that adds the newest day (decision 077).

## 046. Listing slots: public, free and future only, by Indian date

- **Chose:** `GET /doctors/:id/slots?from=&to=` needs no login and returns only `free` slots that have not started, oldest first. `from` and `to` are Indian calendar dates (`YYYY-MM-DD`, real dates only), default today and the next 6 days, at most 31 days per request. Times are UTC ISO strings, plus a `timezone` field so clients know how to display them.
- **Why:** UTC strings are unambiguous and the client formats them locally. The 31-day cap and the validated dates stop huge or nonsense queries. It shares the `search` rate limit.

## 047. A doctor edits only their own week, by token

- **Chose:** `/doctors/me/availability` always uses the user id inside the access token, never an id from the request, and requires the `doctor` role. Admins get 403 for now.
- **Why:** a doctor can never change anyone else's calendar, because there is no way to name someone else. An admin tool to manage doctors comes with the admin features.

## 048. Overruns (a 10:00 call that runs until 10:35)

- **Raised by Sukumar.** A slot is a **booking time, not a stopwatch**. The app does not cut a consultation off, and it does not move later bookings. The 10:30 patient keeps their slot and simply waits a few minutes, like in a real clinic.
- **Why not auto-shift later patients:** it is complicated and often wrong (the next call may finish early), and patients rely on their booked time.
- **Mitigations, none needed for v1:** a buffer inside the slot length; the doctor marks the next free slot `blocked` when they expect to run long; longer visits book two consecutive slots; a "running late" notification to the next patient (Phase 4); and later, recording the actual start and end times on the appointment for analytics.
- **Interview answer:** "Slots are a scheduling grid for bookings, not a timer. Overruns are handled by buffers, blocking the next slot, multi-slot appointments and late notifications, not by reshuffling bookings."

## 049. Booking claims the slot atomically, then writes the appointment

- **Chose:** `POST /appointments` runs `Slot.findOneAndUpdate({ _id, status: 'free', start: { $gt: now } }, { status: 'booked' })`. That is ONE database command that checks and changes together. If it returns nothing, the slot was taken, blocked, already started, or does not exist, and a second lookup picks the right error (404 `SLOT_NOT_FOUND`, 409 `SLOT_IN_THE_PAST`, 409 `SLOT_TAKEN`).
- **Why:** "look, then change" lets several patients all see "free" before anyone changes it. MongoDB applies a single-document update one at a time, so with 10 simultaneous requests exactly one finds the slot free. A test fires 10 at once and expects one 201 and nine 409.
- **Second safety net:** a partial unique index on `appointments.slotId` where `status = 'booked'`. Even a bug in the code could not save two booked appointments for one slot. It is partial so a cancelled appointment does not block rebooking (step 2e).
- **Alternative rejected:** a Redis lock around "check then update". It adds a moving part, and the database can already do this safely by itself.

## 050. Who may book, and what an appointment copies

- **Chose:** only the `patient` role can book (doctors and admins get 403). The patient is the user in the access token, never an id in the body, so nobody books on behalf of somebody else. Body: `slotId` and an optional `reason` (at most 500 characters, never logged because it may be private health information).
- **Copies `start` and `end` from the slot** onto the appointment, so history and reminders do not need a second lookup. The doctor id is also copied.
- **Not done yet, on purpose:** a rate limit on booking, an idempotency key (so an agent retry is safe, section 9 of the brief), and stopping one patient from holding two overlapping appointments with different doctors.

## 051. No transactions: undo by hand if the second step fails

- **Chose:** if saving the appointment fails after the slot was claimed, the code sets the slot back to `free` (only if it is still `booked`).
- **Why:** MongoDB transactions need a replica set, and our Docker MongoDB is a single server. Adding one is possible later (decision to revisit before deploy).
- **Known gap:** if the server crashes between the two steps, the slot stays `booked` with no appointment. The nightly repair finds such slots (decision 078).

## 052. A duplicate-key error while booking is a lost race, not a crash

- **Chose:** if saving the appointment is refused by the unique index (error 11000), the answer is `409 SLOT_TAKEN`, and the slot is left `booked`.
- **Why:** the index only refuses us when the slot already has a booked appointment, so the slot is not ours to give back. Leaving it `booked` also repairs a slot that wrongly said `free`. Before this, the patient got a 500 and the slot was set back to `free`, which kept the inconsistency.
- **Still true:** any other failure (a database hiccup) still gives the slot back, as in decision 051.
- **Shared helper:** `isDuplicateKeyError` now lives in `lib/errors.ts`, used by auth and booking.

## 053. Cancelling an appointment (step 2e, first half)

- **Chose:** `POST /appointments/:id/cancel`. The patient who booked it, or the doctor it is with, may cancel. Admins get 403 for now. Not allowed once the appointment has started.
- **Two steps, in this order:** (1) one atomic update on the appointment, `booked` to `cancelled`, only if it is still booked, not started, and owned by the caller; (2) then the slot goes `booked` to `free`. Cancelling twice, or ten times at once, frees the slot once. If a late second cancel arrived after somebody else rebooked the slot, it is refused and the new patient keeps the slot.
- **Why appointment first, slot second:** a crash between the two leaves a slot stuck as `booked` (same known gap as decision 051, and the nightly repair of decision 078 fixes both). The other order could leave a free slot with a booked appointment on it, which is worse.
- **Ownership answers 404, not 403:** an appointment that is not yours looks exactly like one that does not exist, so nobody can discover which appointment ids exist.
- **Known limit:** if the doctor changed their week after the booking, the freed slot may be at a time they no longer work. To be fixed together with leave days.
- **Next (separate step):** reschedule = book the new slot first, then cancel the old one, so a failed reschedule never leaves the patient with nothing.

## 054. Rescheduling: win the new slot first, cancel the old appointment second

- **Chose:** `POST /appointments/:id/reschedule { slotId }`, patients only. The code (1) looks at the old appointment (read only, for a clear error), (2) books the new slot with the normal atomic booking, (3) cancels the old appointment with the normal atomic cancel, which frees the old slot.
- **Why this order:** if the new slot is gone, nothing has changed and the patient keeps their appointment. Cancelling first could leave them with nothing. If step 3 fails after step 2 succeeded (for example the old appointment was cancelled in another tab a moment ago), the new booking is cancelled again, so the patient never holds two appointments.
- **Same doctor only** (`400 DIFFERENT_DOCTOR`); the same slot is refused (`400 SAME_SLOT`). Moving to another doctor is a new booking plus a cancel. The reason text is carried over.
- **No new database rule needed:** reschedule is built from booking and cancel, so it inherits their race safety. Tests: 10 reschedules of one appointment at once give one winner and no leaked slots; two patients after the same new slot give one winner and the loser keeps the old appointment.
- **Known gap (same as 051 and 053):** if the undo itself fails, or the server crashes between the steps, a slot can stay stuck as `booked`, or the patient holds both visits. The nightly repair frees the slot (decision 078). It cannot know that two visits were meant to be one, but the patient sees both and can cancel one.

## 055. History lists: one endpoint, the page of the person in the token

- **Chose:** `GET /appointments`. A patient gets the appointments where they are the patient (with the doctor's name and speciality); a doctor gets the ones where they are the doctor (with the patient's name and the reason). Admins get 403 for now. The filter comes from the access token, so there is no id in the URL that could name somebody else's page.
- **Filters:** `from` and `to` are Indian calendar dates, cut at Indian midnight (a doctor's "my day" is `from=to=that date`). Default: start today, no end date. `status` is optional (default: all statuses, so cancelled ones show too). `page` and `limit` (at most 50). At most 366 days between `from` and `to`. Soonest first, with the id as a tie-breaker so paging never repeats or skips a row.
- **Privacy:** only names (and the reason, for the doctor). Never an email address. The names come from one extra query per page, not one per row.
- **Indexes:** `(patientId, start)` and `(doctorId, start)`, exactly what these lists filter and sort by.
- **Why one endpoint for both roles:** less code, and a single tool for the AI agent later.
- **Not done yet, on purpose:** a rate limit for this endpoint, and an admin view of all appointments (comes with the admin features).

## 056. The web app: stack and how login works in the browser (Phase 3, first slice)

- **Chose:** React 19 + Vite, React Router (library mode), TanStack Query for server data, Zustand for the logged-in user, React Hook Form + Zod for forms, Tailwind CSS for styling.
- **Rejected:** Redux Toolkit (much more code for one small piece of state), React Context (more boilerplate, re-renders every consumer), CSS Modules and Mantine (less of a keyword in job posts, or you learn the library more than the CSS).
- **Server data vs. app state:** doctors, slots and appointments live on the server, so TanStack Query fetches, caches and refetches them. Zustand holds only "who is logged in" and the access token. Mixing the two in one store is the most common beginner mistake.
- **Token handling:** the 15-minute access token lives in memory only (never `localStorage`, which any injected script can read). The refresh token is the httpOnly cookie the API already sets. When the page opens, the app calls `POST /auth/refresh` to get a new access token, so a reload keeps you logged in.
- **One refresh at a time:** the API rotates the refresh token on every use and treats reuse as theft. If several requests fail with 401 together, all of them wait for a single shared refresh request, then retry once. This also stops React StrictMode (which runs effects twice in development) from logging the user out.
- **Route guard is only for comfort:** `RequireAuth` sends anonymous visitors to `/login`, but the API is what really protects data.
- **Register logs you in:** the API's register returns only the user, so the web app calls login right after.
- **Form rules are repeated on purpose:** the browser checks with Zod for fast feedback, and the API checks again. Later a shared package can hold one copy.
- **Not done yet:** web tests (React Testing Library), booking screens, doctor and admin dashboards, a production build served by Nginx (Phase 5).

## 057. Booking screens (Phase 3, second slice)

- **Chose:** a doctor page (`/doctors/:id`) that shows one week of free times at a time, up to 4 weeks (as far as slots exist), and an appointments page (`/appointments`) with cancel and reschedule. One `SlotPicker` component serves both booking and rescheduling.
- **No date-picker library:** a list of days with time buttons is enough, is easy to use on a phone, and is easy to explain.
- **Always Indian time:** the screens format with `Asia/Kolkata`, so a visitor abroad sees the clinic's times, matching the API (decision 031 onwards).
- **After any change, ask the server again:** booking, cancelling and rescheduling invalidate the cached slot and appointment lists. We do not guess the new state in the browser (no "optimistic update"), because another patient can take a time at any moment. If that happens the API says `SLOT_TAKEN`, the screen shows it and reloads the free times.
- **Double clicks:** the button is disabled while the request is in flight. This is only comfort; the database rules are what stop double booking.
- **Cache key includes the user id** for the appointment list, so a second person on the same browser can never be shown the first person's cached list.
- **Buttons follow the data:** patients see Reschedule and Cancel, doctors see Cancel only, and neither is shown after the start time. The API enforces the same rules.
- **Not done yet:** doctors editing their weekly hours, admin screens, web tests.

## 058. The doctor's weekly hours screen (Phase 3, third slice)

- **Chose:** `/availability`, doctors only. The whole week is edited as a local draft and sent in one `PUT /doctors/me/availability`, because that is how the API works: it replaces the week, so there is never a half-saved one.
- **Draft versus saved:** the draft lives in component state and starts from the saved week. Save is enabled only when the draft differs from the saved week and every block is valid. A background refetch never overwrites what the doctor is typing.
- **Dropdowns instead of free text:** the API accepts only full and half hours, so the screen offers only those. Most invalid input becomes impossible instead of being reported.
- **Same rules checked twice:** end after start, and no overlap on the same day. In the browser for quick feedback (plain functions in `week.ts`, easy to test), in the API for safety.
- **At most 3 blocks a day** in the screen. The API limits the whole week to 21.
- **"Copy to other days" (added later):** one day's hours can be copied to any other days. Days without hours are ticked already, days with hours are not, and ticking one says that its hours get replaced. Sunday is never ticked for the doctor. It only changes the draft, so the API did not change. **Rejected:** one "same for all days" button, because it would overwrite a day that is different on purpose and open Sundays unnoticed.
- **Known limit:** the last possible end time is 23:30, because the API's clock format has no 24:00.

## 059. The look of the web app: a clinic nameplate

> Replaced by decision 060. Kept here because the log records what we tried, not only what stayed.

- **The idea:** the enamel nameplate outside an Indian clinic, on a two-tone painted wall. Doctors are shown as nameplates, the date of a visit is a small plate, and the login page is a plate on the wall. It says "clinic" without stock photos or the usual pale teal.
- **Colours:** enamel blue for plates and actions, pale wall green behind everything, red only for errors and cancelling, marigold only to mark today and for focus on a plate. They are defined once, in `index.css`. Tailwind's built-in colours are switched off there, so a stray colour cannot creep in.
- **Font:** Anek Latin by Ek Type, an Indian type foundry (open licence, OFL). One file covers every weight and width, so names use the wide cut and text the normal one. It is served by our own app (`@fontsource-variable/anek-latin`), so no visitor's IP address goes to a font service.
- **Time is what people come for, so it is what they see:** a week strip with the number of free times per day, then times grouped into morning, afternoon and evening. Doctors see their week as timelines.
- **Phones first in the details:** a bottom tab bar within thumb reach, controls at least 40px tall (most are 44px or more), and no sideways scrolling.
- **Accessible by default:** visible keyboard focus, real labels, pressed states announced, animation off for people who ask for less motion.
- **Rejected:** a component library (looks like every other app and hides the CSS I want to be able to explain) and an icon package (five small icons are drawn in one file).
- **Not done:** dark mode. The colours are named by role, so it can be added in one place.

## 060. A modern workspace look, with light and dark themes (replaces 059)

- **Why change:** the nameplate theme felt old-school. I compared three modern mockups (workspace, friendly cards, dark dashboard) and chose the workspace.
- **The idea:** the doctor list on the left, the chosen doctor's whole week on the right, so booking needs no page changes. `/` and `/doctors/:id` share one parent route, so the search and the list stay put while the right side changes.
- **Rows are times, columns are days:** 11:00 is at the same height in every column, so days are easy to compare and a gap means that time is taken.
- **Colour has a meaning:** green = a free time, ink (black, or near-white in dark) = your own choice: the time you picked, unsaved hours, your next visit. Red is only for errors and cancelling. Doctors with the same speciality share an avatar colour.
- **Phones get a different layout, not a squeezed one:** list and doctor become two pages, and the week becomes "pick a day, then a time". `useMediaQuery` chooses, so only one version is in the page at a time.
- **Themes: Light, Dark or Device.** Every colour is `light-dark(light value, dark value)` in `index.css`, and `color-scheme` on `<html>` decides which one the browser uses. The screens never mention a theme.
- **Rejected:** Tailwind's `dark:` classes (every element needs its colours written twice, and one is always forgotten).
- **No white flash:** `public/theme.js` runs before the page is drawn and applies the saved choice. It is a file, not an inline script, so a strict Content-Security-Policy can allow it in Phase 5. The choice is in `localStorage`, which is fine for a preference and still forbidden for tokens.
- **Account menu:** the browser's own `popover`, which closes on Escape or an outside click without a library.
- **Font:** Geist (open licence, OFL), served by our own app like the previous one.

## 061. Doctor search also returns the next free time

- **Chose:** `nextFreeAt` on every doctor in `GET /doctors` and `GET /doctors/:id`: the start of the first free future slot, or `null`.
- **One query for the whole page:** an aggregation finds the earliest free slot of all doctors on the page together. Asking once per doctor would be 20 extra queries for a page of 20 (the "N+1 queries" problem).
- **Rejected:** saving the next free time on the doctor profile. It would need an update on every booking, cancel, reschedule and hours change, and would silently become wrong as time passes.
- **It is a hint, not a promise:** someone can take that time a second later. The atomic update at booking time is still what decides.

## 062. New doctors get an invite link and choose their own password

- **Chose:** `POST /admin/doctors` creates the account **without** a password and returns a random invite token, once. The admin gives the doctor the link `/invite#<token>`; `POST /auth/accept-invite` turns the invite into a password.
- **Why:** the admin never knows a doctor's password, so nobody else can log in as the doctor. Doctors read private reasons for visits, so this matters.
- **Rejected:** the admin types a first password (two people know it, and it is usually never changed), and doctors registering themselves (then an admin has to check who they really are).
- **Same recipe as refresh tokens:** 32 random bytes, only a SHA-256 hash in the database, valid for 72 hours, used in one atomic update. Five people using the link in the same instant: one wins (a test proves it).
- **The token goes after a `#`:** browsers never send that part to a server, so it cannot end up in access logs.
- **A new link replaces the old one, and only exists for a doctor without a password.** Otherwise "send a new invite" would be a way to take over an account.
- **A trap we avoided:** login compares unknown emails with a throwaway hash, so that they take as long as real ones. An invited account has no hash either, so that throwaway password would have opened it. Login now refuses any account without a password, and a test tries exactly that.
- **At first the admin copied the link by hand.** Since Phase 4 it also goes out by email (decision 071).

## 063. Switching a doctor off is one field, and booked visits stay

- **Chose:** `active: false` on the account. Login, refresh, the public search, the free-slot list and booking all look at that one field, so there is no second copy that can disagree.
- **Booked visits stay.** A patient's visit should never disappear silently. The admin sees `upcomingVisits` and cancels them one by one if needed.
- **Free slots stay in the database too.** Nobody can see or book them, and when the doctor returns they are simply back. No new slots are made while the doctor is off; switching on tops the calendar up.
- **Booking checks the switch itself.** Hiding a doctor from the search is not enough: a patient may still have the page open. They get `409 DOCTOR_UNAVAILABLE` and the slot is given back.
- **Rejected:** deleting the doctor (old visits would point at nobody), and deleting the free slots (more steps that can fail halfway, and a cancelled visit would create a free one again).
- **Cost:** each public search asks for the list of active doctor ids first. There are few doctors, and `users` now has an index on `role`.
- **Known limit:** an access token the doctor already has works for up to 15 more minutes (the same trade-off as a role change). All refresh tokens are cancelled at once.

## 064. An audit log of admin changes

- **Chose:** a collection `auditLogs` with who (`actorId`), what (`action`), which record (`resourceType`, `resourceId`), from where (`ip`) and when. Written for every admin change, and when a doctor uses an invite.
- **Only ids.** No names, emails or reasons, so the log itself is not a new place where private data can leak.
- **Written after the work succeeded,** so it never claims something that did not happen. If the line cannot be saved, the server log shouts about it and the request still succeeds: the change is already made, and an error would only make the admin do it again.
- **Not done yet:** a screen to read it (use the Mongo browser), logging of reads, and logging what patients and doctors do.

## 065. What an admin sees of a visit

- **Chose:** own routes under `/admin`. `GET /admin/appointments` shows every visit with both names, filtered by doctor, status and date; `POST /admin/appointments/:id/cancel` cancels one, with the same atomic code as everybody else.
- **Never the reason.** It is health information between patient and doctor, and running the clinic does not need it. The admin answers are built from a type that has no `reason` field, instead of removing it afterwards.
- **One guard for the whole router:** `authenticate` and `requireRole('admin')` stand in front of all of `/admin`, so a route added later cannot be left open. A test takes the routes from the API docs and tries every one as nobody, as a patient and as a doctor.
- **`GET /admin/stats`:** doctors by status, number of patients, and visits and free times for today and the next six Indian days. MongoDB counts per day; the code fills in the empty days.

## 066. The admin screens

- **Same look, same parts:** the doctors screen uses the two panes patients already have. The search box, the dropdown and the pane layout became shared components instead of copies.
- **The guard in the browser is for comfort, not for safety.** `RequireAuth role="admin"` sends others to their own start page, so nobody lands on a screen full of errors. The real guard is the API: it checks the role in the token on every request, whatever the browser shows.
- **The overview draws its own bars.** Seven rows with two numbers each need no chart library. The numbers stand next to the bars, so nothing depends on seeing a colour or guessing a length, and every row is a link to that day.
- **Filters of the visits page live in the address** (`/admin/visits?day=...&doctor=...`). So the overview can link to one day, and Back and reload keep the filters.
- **After any admin change, all admin data is asked again.** One switch can change the list, the visits and the overview. Working out exactly which would save a few small requests and is easy to get wrong.
- **Opening "Doctors" goes to the first doctor's own address.** Showing "whoever is first in the list" went wrong: switch a doctor on while looking at "Switched off", and they left the list and the screen at once.
- **The screen is honest about what does not exist yet:** after cancelling a visit it says that nobody gets a message. (Since decision 073 both do get one.)

## 067. The invite link in the browser

- **Shown once, kept only in memory.** The API cannot show it again (it stores a hash), and we do not put it in the address, the browser history or `localStorage`. Reload, and it is gone: the admin makes a new link.
- **The invite page asks for the password twice.** Register asks once. Here the link works only once and there is no "forgot password" yet, so a typing mistake would lock the doctor out.
- **After saving, the doctor is logged in and lands on "My hours",** because without hours nobody can book them. The used link is also replaced in the browser history.

## 068. Tests for the web app

- **Chose:** Vitest with React Testing Library, in `apps/web/tests`. They open the whole app at an address and then do what a person does: find a button by its name, click it, read the result. They do not look at component state or CSS classes, so changing the design does not break them.
- **Vitest here, Jest in the API.** The web app is built by Vite, and Vitest reads the same modern code without extra setup. Jest would need a translation step for things like `import.meta.env`. **Cost:** two test tools in one repo, but they are written almost the same way.
- **MSW plays the API.** The app calls `fetch` as always, and MSW answers. **Rejected:** replacing our own `api()` function in tests, because then the token, the refresh and the error handling would never be tested.
- **A request nobody prepared an answer for fails the test,** instead of going to a real server. Each test also waits for its own requests, so none can end up in the next one.
- **It is always Thursday 24 December 2026, 9:00 in India, on a computer in New York.** So the result does not depend on the day, and a mistake with time zones shows up.
- **What they cannot see:** the look of a page (jsdom draws nothing), and whether the real API still answers like the pretend one. The first we check by eye, the second is covered by the API's own tests. A few tests in a real browser against the real API would close that gap; not done yet.
- **Checked that the tests can fail:** we broke the app on purpose in 17 ways (no admin guard, double booking on a double click, Sunday ticked, ...) and every one was caught.
- **They found a real mistake on day one.** When the access token ran out for several requests at once, a request whose 401 came late asked for a second new token, although the first was already there. It only showed on GitHub's slower computer. `api()` now first looks whether the token was replaced in the meantime, and a test holds one answer back to check exactly that.

## 069. The worker lives inside the API folder

- **Chose:** one folder and one Docker image, two programs: `src/index.ts` answers requests, `src/worker.ts` does the jobs. Docker starts the same image twice, with a different command.
- **Why:** the worker needs the same models, the same time rules and the same mail code. In a folder of its own it would need copies, and copies drift apart.
- **Still two programs.** A slow mail server cannot slow a booking down, and one can restart without the other.
- **The worker does not get the secret that signs tokens.** It has its own, shorter list of settings, because it never logs anybody in.
- **Rejected:** a third shared package for models and helpers (more setup than this project needs today), and running the jobs inside the API (then two copies of the API would also mean two workers, wanted or not).

## 070. Emails: Nodemailer, and Mailpit on a laptop

- **Chose:** Nodemailer sends over SMTP, the language every mail server speaks. In development the server is Mailpit: it accepts every email, delivers none, and shows them at http://localhost:8025.
- **Why:** a test can never write to a real person, nobody needs an account to run the project, and going live only means another `SMTP_URL`.
- **Rejected:** the library of one mail company (tied to them, and an account and a key are needed from day one).
- **Emails are built from tables with a style on every element.** Many mail programs ignore modern CSS. One shared layout, light and dark, plus a plain text version.
- **Names are escaped.** Somebody who registers as `<b>Ravi` gets their name shown, not run as HTML.
- **Mail errors lose their text.** Mail servers like to repeat the address in the error, and errors end up in logs and in Redis. Only the code is kept.

## 071. The invite email goes out directly, not through the queue

- **Chose:** the API sends it while the admin waits, for a few seconds at most, and the answer says `emailed: true` or `false`. The screen still shows the link either way.
- **Why:** the admin can act at once if it failed. And the link is a secret: in the queue it would lie in Redis in readable form, although the database only keeps a hash.
- **Cost:** no automatic second try. The admin has the link, or makes a new one.
- **`emailed: true` means the mail server accepted it,** not that somebody has read it.

## 072. Reminders before a visit

- **Chose:** two jobs per visit in BullMQ, one day and one hour before. A job is a note in Redis with a time on it; the worker picks it up when that time comes. A timer inside the API would be gone after every restart.
- **A job holds only the id of the visit.** Name, address and time are looked up when the email goes out. So nothing private lies in Redis, and nothing can be out of date.
- **Cancelling does not remove the jobs.** They wake up, see that the visit is not booked any more, and stay silent. One check covers every way a visit can end. Moving a visit makes a new visit, which gets its own two jobs.
- **If sending fails, it is tried again** after 1, 2, 4 and 8 minutes. After that the job is kept for a week, so we can see what went wrong.
- **Too late is worse than nothing.** If the worker was off, a reminder is skipped once the visit has started, and the "one day" one is skipped when the "one hour" one is due as well.
- **Planning twice sends once,** because each job has a fixed id (`<visit>-day`). **Better twice than never:** if the worker crashes right after sending, the job runs again. An email cannot be taken back, so "exactly once" is not possible.
- **A booking never fails because of a reminder.** If Redis is down, the visit is booked, the log says which reminders are missing, and the patient waits 2 seconds at most.
- **A trap we avoided:** BullMQ has a "fail fast" option, but if Redis is down when the API starts, that queue stays broken after Redis is back. We look at the connection ourselves instead, and tried it: Redis off, back on, frozen and restarted.
- **The email says who and when, never why.** No reason and no speciality, and the subject does not name the doctor, because it shows on a locked phone.
- **Reminders that could not be planned** while Redis was down are added at night (decision 077).

## 073. Messages behind the bell

- **Chose:** a collection `notifications`, one document per person and message. It holds only ids: who it is for, what happened, which visit, and when it was read. The names and times are looked up when somebody opens the panel, so nothing private is copied and nothing can be out of date.
- **You only hear what somebody else did.** The doctor hears when a patient books, moves or cancels. The patient hears when the doctor or the clinic cancels, and before a visit. Nobody gets a message about their own click, and no message is for an admin, so admins have no bell.
- **The API sends what happened, not a sentence.** The web app writes the words at the moment of reading. A reminder made yesterday said "tomorrow", and today it has to say "today". It also leaves room for another language later.
- **A reminder goes away when it is not true any more:** the visit started or was cancelled, or the "one hour" message is there too.
- **A message cannot be there twice.** A unique index on person + visit + kind makes the database refuse a second copy, even if a reminder job runs again after a crash. This is the difference from an email (decision 072), which cannot be taken back.
- **In a reminder job, the bell comes first and the email second.** So the message is there even when the mail server is down.
- **A cancelled visit stays cancelled, even if its message cannot be saved.** The answer is still "done", and the log gets the ids. Same rule as for reminders and the audit log.
- **MongoDB deletes messages after 90 days by itself** (a TTL index). No clean-up job to write, and personal data is not kept longer than needed.
- **Rejected:** working the messages out from the list of visits each time. It needs no new collection, but there is no place to remember "read", and a moved visit would look like one cancelled and one new visit.

## 074. The bell in the browser

- **The browser asks every minute,** and only while the tab is in view. Simple, and good enough until live updates come in step 4c. (They are there since decision 075; asking stays as the safety net.)
- **Opening the panel marks the messages as read,** by their ids. "Mark all as read" would be shorter, but it would also swallow a message that arrived a second ago and was never on the screen.
- **What was new keeps its dot until the panel closes.** Otherwise everything would look old in the moment you look at it.
- **The number goes away before the server has answered.** If saving failed, it comes back. The number is counted from the same list the panel shows, so the two can never disagree.
- **Found by looking, not by a test:** the panel opened where it was scrolled to last time, so a new message could be hidden above. It now opens at the top, and a test checks that.

## 075. Live updates: the server rings, the browser looks

- **Chose:** every open tab keeps one WebSocket connection to the API (Socket.IO). When a message is saved for somebody, the API rings at their tabs. The ring has **no content**. The browser then asks the normal endpoints what is new, and the bell and the list of visits change at once.
- **Why a ring without content:** the normal endpoints already check who is asking and what they may see. Sending the message itself would need the same rules a second time, and one mistake there would leak a visit to a stranger. **Cost:** one more small request per ring.
- **The way of a ring:** API or worker -> Redis -> every copy of the API -> its own browsers. It has to go through Redis, because no browser is connected to the worker, and with two copies of the API the person may be connected to the other one. The Socket.IO Redis adapter and emitter do this.
- **The ring comes after saving.** Whoever hears it looks at once, and the message has to be there.
- **Only WebSocket.** Socket.IO normally starts with many small requests that must all reach the same copy of the API. One connection has no such problem, so the load balancer needs no special rule.
- **The old check stays as a safety net:** every 5 minutes with a live connection, every minute without one. Redis does not keep a ring for somebody who is away for a moment, so a ring can get lost. The page also looks after every new connection.
- **Rejected:** Server-Sent Events. They would be enough, because browsers only listen here. But they cannot send our access token in a header, and we would have to build the reconnecting and the way through Redis ourselves.
- **For the deployment (Phase 5):** Nginx must pass the `Upgrade` header on, or no WebSocket gets through.

## 076. Who may keep a live connection open

- **The same access token and the same check as for every request** (`verifyAccessToken`). The token comes in the first message: not in the address, because addresses end up in log files, and not as a cookie, because a browser sends cookies along from any website.
- **The connection ends when the token does.** A request is over in a moment, but a connection could stay open for days, long after the account was switched off. After 15 minutes at most the API hangs up, the browser gets a new token if it still can, and connects again.
- **Browsers cannot say anything here.** The API listens to no event from them, and hangs up on anybody who sends more than a token needs.
- **A trap we avoided:** the Socket.IO packages send to Redis without looking at the answer. If Redis is away, that is an error nobody handles, and Node stops the whole program for it. We catch it, write one line in the log and go on. Tried with a Redis that was off, back on and frozen.
- **A second one:** "send to these rooms" with an empty list means "send to everybody". The doorbell does nothing when there is nobody to tell.
- **Stopping the API** hangs up on the browsers first. Otherwise it would wait for them to leave, and they never do.

## 077. Nightly jobs

- **Chose:** three small tasks in the worker, every night at 3:00 Indian time: add the newest day of free times, free stuck times (decision 078), and add reminders that are missing. BullMQ keeps the plan in Redis, so with two workers a task is still done once a night. If one fails it is tried again after 1, 2, 4 and 8 minutes, and the other two are done anyway.
- **They repair, they do not count on last night.** Each task compares how things are with how they should be, and changes only the difference. So running one twice, or after a week of pause, is safe. (The word for this is "idempotent".)
- **Also once at every start.** This closes a trap in BullMQ: starting the worker replaces the plan, also a run that is overdue. On a computer that is off at 3:00 the jobs would never run. The option `immediately` runs them at the start, and then every night.
- **A reminder is never sent twice by this.** Once it is sent its moment has passed, and only moments that are still ahead are added.
- **Known limits:** a visit booked for the same day while Redis was down gets no reminder, because the night comes too late. And if a doctor saves new hours in the same moment as the job runs, times from the old hours can come back; saving again removes them.
- **By hand:** `make nightly` does the three tasks right now and prints what they changed. It replaces `make slots`, which did only the first.
- **Rejected:** a cron job on the server. It lives outside the project, does not run on a laptop, does not try again, and would run once per server.

## 078. Freeing stuck times

- **What is stuck:** a future slot says `booked`, but no booked appointment belongs to it. It happens when the server stops between the two steps of booking or cancelling (decisions 051 and 053). Without a repair, nobody could ever book that time.
- **The danger:** a booking that is happening right now looks exactly the same for a few milliseconds. Freeing that slot could give one time to two patients. So only slots that nobody has touched for ten minutes count (`updatedAt`), and that check is part of the update itself. A time that is cancelled and booked again while the repair runs is safe too.
- **Found by trying it, not by the tests:** adding free times went over all existing slots, and Mongoose wrote a new `updatedAt` on each, although nothing else changed. So right after that task no slot looked old enough, and the repair never did anything. All tests were green, because their stuck slot was at a time outside the doctor's hours. Now existing slots are not touched at all, and the test uses a real calendar.
- **The other way round** (a slot says `free`, but has a visit) repairs itself at the next booking (decision 052).

## 079. Nginx as the front door

- **Chose:** Nginx is the only part of the live setup that the internet can reach. It does four jobs: HTTPS, handing out the finished files of the web app, passing `/api` on to the API (a reverse proxy), and sharing the work between two copies of the API (a load balancer).
- **Why:** one small program (it used 11 MB of memory here) for all four jobs, on a server we rent for little money. It is also what most companies run, so there is an answer for every problem.
- **Rejected:**
  - Caddy: gets HTTPS certificates by itself with two lines of settings. The best choice if simple is all that counts. Here the goal is also to learn what happens.
  - Traefik: finds new containers by itself. Useful with many services that come and go; we have three.
  - HAProxy: the strongest load balancer of the four, but it does not hand out files, so we would need a second program.
  - A load balancer from a cloud provider (AWS, Google): keeps working when a whole server dies. The right choice with more than one server, and it costs money every month even when nobody visits.
  - Only Node: it could do all of this, but slower, and a mistake in our own code would then stand directly on the internet.

## 080. One address for the web app and the API

- **Chose:** `https://domain/` for the pages and `https://domain/api/` for the API, instead of `api.domain`.
- **Why:** for the browser it is one website. No extra permission request (CORS "preflight") before each call, the login cookie never leaves its own site, and one certificate is enough. The built web app only knows `/api`, so the same image works for every domain.
- **What it needs:** Nginx cuts off `/api`, so the routes in the code stay as they are. Two things the browser sees must know it, and get it from `PUBLIC_PATH`: the path of the login cookie and the API docs.
- **Rejected:** `api.domain`. Better when other companies or a mobile app use the API too, or when it runs somewhere else. We can add it later without changing the code.

## 081. Two copies of the API

- **Chose:** `api-1` and `api-2` run the same image. Nginx gives each request to the copy with the fewest open connections (`least_conn`), because a live connection stays open for minutes and would make "one after the other" unfair.
- **Why it just works:** the API remembers nothing between two requests. Sessions are in MongoDB; rate limits, jobs and the ring for live updates go through Redis. So it does not matter which copy answers.
- **Measured** with three patients who book and cancel without a pause (about 200 requests per second) on a laptop:

  | What happened                                 | Failed requests                                                              |
  | --------------------------------------------- | ---------------------------------------------------------------------------- |
  | One copy crashed                              | 2 of 1,618, the ones it was working on. It was back by itself within seconds |
  | One copy was stopped                          | 0 of 1,218                                                                   |
  | Both copies were updated, one after the other | 0 of 3,062                                                                   |

- **A booking is never sent twice.** If a copy dies while it works on a `POST`, Nginx cannot know how far it got, so the visitor gets an error instead of maybe two bookings. In the test one of those bookings did exist in the database, although the patient had got an error. The full answer to this is an idempotency key, which we plan for the AI agent.
- **A new connection for every request to the API** (`keepalive 0`). Since version 1.29.7 Nginx keeps them open, which is a bit faster. But then a request can meet a copy that is just hanging up, and fail although the other copy is fine. Between two containers on one computer a new connection costs almost nothing.
- **The honest limit:** both copies, Nginx and the database are on one server. If that server dies, everything is gone until it is back. Two copies help against crashes and during updates, not against that. The next steps would be a second server, a load balancer from the provider in front, and a database that runs on several machines.

## 082. Updates that nobody notices

- **Chose:** `infra/live.sh` updates one part after the other and waits until each one is healthy: first `api-1`, then `api-2`, the worker, and the web app last, because new screens may need new endpoints. If a step fails the script stops, and what is left keeps running.
- **Nginx is reloaded, not replaced.** In the first version the web app was inside the Nginx image, so every new version replaced Nginx. Measured: 3.6 seconds without a site and about 200 failed requests. Now the image of the web app only puts its files into a folder that Nginx reads, and Nginx gets the word to look again.
- **Three small things make that safe:**
  - The new rules are checked before they are copied. Tried with a mistake in them: the script stopped, and the site did not change.
  - Old files stay for 30 days, because a tab that was opened before the update may still ask for them. `index.html` is replaced last and in one step.
  - `keepalive_min_timeout 5s`. Without it, 43 of 13,324 requests were cut off in 12 reloads; with it, 0 of 11,866.
- **What this asks from us:** for a few seconds the old and the new version run side by side. So a change of the API or the database must also work with the version before it.
- **Still a short gap:** when Nginx itself gets a new version, a few times a year.
- **Rejected:** Kubernetes and Docker Swarm. They do this for you, over many servers, and are the right tool there. For one server they are more work than everything they would replace.

## 083. Locks in the live setup

- **Two networks.** Nginx is in one, MongoDB and Redis in the other, and only our own code is in both. Nginx cannot even find the database. The data network has no way to the internet.
- **The API logs in to MongoDB as a normal user** that can read and write our database and nothing else. The admin password is not in the API.
- **Our containers cannot do much:** no root, no special rights, and a disk they cannot write to. The worker does not get the secret that signs logins, because it does not need it.
- **Memory limits on every part,** so one that goes wrong is restarted instead of taking the server down.
- **Rules for the browser** (Content-Security-Policy and a few more): the page only runs code from our own address. No exceptions like `unsafe-inline` were needed: `theme.js` is a file (decision 060), and Zod is told not to write code while the page runs (`zod-setup.ts`).
- **"Only HTTPS from now on" (HSTS) counts for our address only.** Helmet, the package that sets such headers in the API, would also say it for every subdomain, and that can block something else on the same domain for a year.
- **The log has no search words:** Nginx writes the path without the part after the "?".

## 084. The live setup also runs on a laptop and in CI

- **Chose:** the same files and the same script everywhere. On a laptop `make live` writes `.env.live` with random passwords and makes a practice certificate for `medbook.localhost` (names that end in `.localhost` always mean "this computer"). Emails go to a pretend mailbox.
- **Why:** mistakes should happen here and not on the rented server. For the same reason CI starts the whole setup on a clean Linux machine for every pull request; Linux is stricter with file permissions than Docker on a Mac.
- **The browser warns about the practice certificate,** and it is right: nobody it trusts has signed it. A real certificate needs a real domain (Let's Encrypt, next step).
- **Separate from development:** other names, other data, other passwords. Both can run at the same time.
- **Fake people only on a practice address.** `make live-seed` refuses every other domain, because the password of those accounts is public.
- **Still open for the real server:** a real certificate, a real mail server, the first admin account, and backups.
