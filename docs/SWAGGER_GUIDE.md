# Swagger guide (read this if you forgot everything)

This explains the API documentation page of MedBook: what it is, how to use it,
how it is built, and **how to add a new endpoint without breaking it**.

## 1. The one-minute version

| Word           | What it is                                                           | Everyday picture                              |
| -------------- | -------------------------------------------------------------------- | --------------------------------------------- |
| **API**        | The list of things our server can do (`/auth/login`, ...)            | A restaurant's kitchen                        |
| **OpenAPI**    | A standard way to _describe_ an API as data (JSON)                   | The written menu                              |
| **The spec**   | Our actual OpenAPI document                                          | Our menu                                      |
| **Swagger UI** | A web page that turns the spec into something you can read and click | The menu printed nicely, with a bell to order |

We have two URLs (with the stack running via `make up`):

- **http://localhost:4000/docs/** is the Swagger page for humans.
- **http://localhost:4000/openapi.json** is the raw spec for machines. The AI agent in Phase 7 will read this one.

(`/docs` without the trailing slash redirects to `/docs/`.)

Why do we have it?

1. **Nobody has to guess** what an endpoint wants or returns, including future you.
2. **The web app and the AI agent** can learn the API from the spec.
3. **Interviews:** "I publish an OpenAPI spec generated from my validation schemas, and CI fails if a route is undocumented."

## 2. Try it in 2 minutes

Start the stack: `make up` (see the README). Then open http://localhost:4000/docs/

1. Open **POST /auth/register**, click **Try it out**, edit the example body if you like, click **Execute**. You should see **201**.
2. Open **POST /auth/login**, **Try it out**, **Execute** with the same email and password. You get **200** and an `accessToken`.
3. Copy the `accessToken` value (without quotes).
4. Click the green **Authorize** button at the top right, paste the token, click **Authorize**, then **Close**.
5. Open **GET /auth/me**, **Try it out**, **Execute**. You see your user. Without step 4 you would get **401**.
6. **POST /auth/refresh** and **POST /auth/logout** need no token. They use the `refresh_token` cookie that login set. The browser sends it by itself, because the Swagger page and the API are on the same address.

Things to notice: the **lock icon** on `/auth/me` means "needs a token"; the response **examples** show the error codes you can get.

**If you suddenly get 429:** that is the rate limiter, not a bug. Login allows 5 attempts per minute per IP address (register: 10 per hour). Wait the number of seconds in the `Retry-After` header and try again. See decisions 027 to 032 in `DECISIONS.md`.

Fake data only. Never type a real password here.

## 3. Where everything lives

```
apps/api/src/
  docs/openapi.ts        <- THE SPEC. Paths, responses, descriptions. Edit this when you add an endpoint.
  docs/admin.ts          <- The /admin part of it, and docs/notifications.ts the /notifications part.
  schemas/auth.ts        <- Zod rules for request bodies. The spec copies the rules from here.
  app.ts                 <- Mounts /openapi.json and /docs (look for "API documentation").
apps/api/tests/
  docs.test.ts           <- The safety net: fails if the docs and the real routes disagree.
docs/DECISIONS.md        <- Decision 024: why it is built this way.
```

## 4. How the spec is built

```
 Zod schemas (schemas/auth.ts)            hand-written parts (docs/openapi.ts)
 "password: min 8, max 128"               "POST /auth/login returns 200 or 401..."
            \                                     /
             \  z.toJSONSchema()                 /
              v                                 v
                  buildOpenApiSpec()  ->  one JSON document
                          |
           +--------------+----------------+
           v                               v
   GET /openapi.json                  GET /docs/  (Swagger UI reads the JSON and draws the page)
```

- **Generated part:** the request bodies (`RegisterRequest`, `LoginRequest`). Change `min(8)` in `schemas/auth.ts` and the docs change by themselves. They cannot disagree with the real validation.
- **Hand-written part:** the paths, summaries, which responses exist, the example error codes. A person must keep these true. The tests help (section 6).

## 5. HOW TO ADD A NEW ENDPOINT (the checklist)

Example: you add `GET /doctors` (list doctors).

1. **Write the route** in its router file, as usual, with validation, guards and tests.
2. **If it takes input,** put the Zod schema in `src/schemas/` and add `.meta({ description, example })` to its fields (those show up in the docs).
3. **Add it to `paths` in `src/docs/openapi.ts`:**
   - the path and method (`'/doctors': { get: { ... } }`)
   - `tags`, a short `summary`, a `description` if there is a rule worth knowing
   - `security: [{ bearerAuth: [] }]` if it needs a token
   - every response it can return (`200`, `400`, `401`, `403`, ...). Copy the helper `errorResponse(...)` and `validationError` from the other endpoints.
4. **If it returns a new shape,** add it under `components.schemas` and point to it with `ref('Name')`.
5. **Run `npm test`.** If you forgot step 3, `docs.test.ts` fails with a list showing the missing route.
6. **Look at it:** `make up`, open `/docs/`, try it out.

Rule of thumb: **no endpoint is finished until it appears in Swagger.**

## 6. What the tests protect (`tests/docs.test.ts`)

| Test                                          | What it catches                                                                                                                   |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Valid OpenAPI document                        | Typos, broken `$ref`s, illegal shapes. Uses a validator library.                                                                  |
| Documents every real route, and nothing extra | You added a route but not its docs, or you deleted a route but left its docs. It compares the real Express routers with the spec. |
| Every operation has tag, summary, response    | Half-written entries                                                                                                              |
| `/auth/me` needs a bearer token               | Someone removing the lock by accident                                                                                             |
| Rules come from Zod                           | The spec drifting away from validation (password minimum, email format, no `role` field)                                          |
| `/openapi.json` and `/docs/` respond          | The pages being broken                                                                                                            |
| Relaxed security policy only on `/docs`       | The relaxation leaking to the rest of the API                                                                                     |

What a failure looks like: Jest prints two lists side by side (documented vs real). The line that is in one and not the other is your problem.

## 7. Gotchas we already hit (so you do not hit them again)

- **The email format disappeared.** Our email rule uses `.pipe(...)`, and the JSON Schema generator loses the `format: email` through a pipe. `fromZod()` in `openapi.ts` puts it back. If you add another field with `.pipe`, check its output.
- **Helmet blocked the docs page.** Helmet adds a header `upgrade-insecure-requests` that makes some browsers try `https://` for the page's own files on plain `http://localhost`. Only `/docs` drops that one directive (in `app.ts`). Every other route keeps the full defaults. A test checks both.
- **The newest `swagger-parser` does not load in Jest.** Version 13 is ESM-only and Jest on Node 22 cannot import it, so tests use version 10.x. Do not "upgrade" it blindly.
- **`/docs` is public**, also once deployed. That is fine for a portfolio. If this API ever held real data, switch it off with an environment setting.
- **Swagger UI cannot show the refresh cookie as a lock.** The cookie is `httpOnly` on purpose (JavaScript cannot read it). The page only works with it because the browser sends it automatically.

## 8. Glossary

- **Endpoint:** one URL plus one method, e.g. `POST /auth/login`.
- **Operation:** OpenAPI's word for an endpoint.
- **Spec / OpenAPI document:** the JSON describing all endpoints.
- **Tag:** a group name, so Swagger shows endpoints in sections (Health, Auth).
- **Schema:** the shape of some JSON (which fields, which types, which limits).
- **`$ref`:** "see the schema named X", to avoid copy-pasting shapes. `ref('User')` writes `#/components/schemas/User`.
- **Security scheme:** how to prove who you are. Ours: `bearerAuth`, a JWT in the `Authorization: Bearer ...` header.
- **Response example:** a sample reply shown on the page. Ours show the error codes.
- **Drift:** docs and code slowly telling different stories. The tests exist to stop it.

## 9. Interview answers

**"How do you document your API?"**
I publish an OpenAPI 3 spec, served as Swagger UI at `/docs` and as JSON at `/openapi.json`. The request bodies are generated from the same Zod schemas that validate input, so the docs and the code cannot disagree. A test fails CI if a real route is undocumented or a documented route does not exist.

**"Why generate from Zod?"**
One source of truth. Change a validation rule once and the validation and the docs both change.

**"Why does it matter beyond humans reading it?"**
It is machine-readable. My AI agent in the last phase uses the spec to learn the tools it can call, and a frontend could generate a typed client from it.

## 10. Check yourself (answers are in this file)

1. What are the two URLs, and who is each for? (Section 1)
2. Which parts of the spec are generated, and which are written by hand? (Section 4)
3. You add a new route and forget the docs. What happens, and where? (Sections 5 and 6)
4. What does the lock icon on `/auth/me` mean, and how do you open it in the page? (Section 2)
