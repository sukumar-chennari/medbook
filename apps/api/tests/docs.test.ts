import SwaggerParser from '@apidevtools/swagger-parser';
import type { Router } from 'express';
import request from 'supertest';
import { buildOpenApiSpec } from '../src/docs/openapi';
import { createAdminRouter } from '../src/routes/admin';
import { createAppointmentsRouter } from '../src/routes/appointments';
import { createAuthRouter } from '../src/routes/auth';
import { createDoctorsRouter } from '../src/routes/doctors';
import { createNotificationsRouter } from '../src/routes/notifications';
import { healthRouter } from '../src/routes/health';
import { testAuthConfig } from './helpers/config';
import { createFakeDoorbell } from './helpers/fake-doorbell';
import { createFakeMailer } from './helpers/fake-mailer';
import { buildApp } from './helpers/session';

const app = buildApp();

// Lists "METHOD /full/path" for every route registered on a router.
function routesOf(router: Router, prefix: string): string[] {
  const found: string[] = [];
  for (const layer of router.stack as unknown as {
    route?: { path: string; methods: Record<string, boolean> };
  }[]) {
    if (!layer.route) continue;
    // Express writes a parameter as ":id", OpenAPI writes it as "{id}". Convert so they compare.
    const path = (prefix + layer.route.path).replace(/\/$/, '').replace(/:(\w+)/g, '{$1}') || '/';
    for (const method of Object.keys(layer.route.methods)) {
      found.push(`${method.toUpperCase()} ${path}`);
    }
  }
  return found;
}

function documentedOperations(): string[] {
  const spec = buildOpenApiSpec() as { paths: Record<string, Record<string, unknown>> };
  return Object.entries(spec.paths).flatMap(([path, ops]) =>
    Object.keys(ops).map((method) => `${method.toUpperCase()} ${path}`),
  );
}

describe('OpenAPI spec', () => {
  it('is a valid OpenAPI 3 document (every $ref resolves, every schema is legal)', async () => {
    // validate() rewrites the object it is given, so hand it a copy.
    const copy = JSON.parse(JSON.stringify(buildOpenApiSpec()));

    await expect(SwaggerParser.validate(copy)).resolves.toBeDefined();
  });

  it('documents every real route, and nothing that does not exist', () => {
    const reminders = { plan: async () => undefined };
    const mailer = createFakeMailer();
    const doorbell = createFakeDoorbell();
    const real = [
      ...routesOf(healthRouter({}), '/health'),
      ...routesOf(createAuthRouter(testAuthConfig), '/auth'),
      ...routesOf(createDoctorsRouter(testAuthConfig), '/doctors'),
      ...routesOf(
        createAppointmentsRouter(testAuthConfig, { reminders, doorbell }),
        '/appointments',
      ),
      ...routesOf(createNotificationsRouter(testAuthConfig), '/notifications'),
      ...routesOf(createAdminRouter(testAuthConfig, { mailer, doorbell, webUrl: '' }), '/admin'),
    ].sort();

    expect(documentedOperations().sort()).toEqual(real);
  });

  it('gives every operation a tag, a summary and at least one response', () => {
    const spec = buildOpenApiSpec() as {
      paths: Record<string, Record<string, Record<string, unknown>>>;
    };

    for (const [path, ops] of Object.entries(spec.paths)) {
      for (const [method, op] of Object.entries(ops)) {
        const where = `${method.toUpperCase()} ${path}`;
        expect([where, Array.isArray(op.tags)]).toEqual([where, true]);
        expect([where, typeof op.summary]).toEqual([where, 'string']);
        expect([where, Object.keys(op.responses as object).length > 0]).toEqual([where, true]);
      }
    }
  });

  it('marks /auth/me as needing a bearer token', () => {
    const spec = buildOpenApiSpec() as {
      paths: Record<string, Record<string, { security?: unknown }>>;
    };

    expect(spec.paths['/auth/me'].get.security).toEqual([{ bearerAuth: [] }]);
  });

  it('takes the request rules from the Zod schemas, so docs and code cannot disagree', () => {
    const spec = buildOpenApiSpec() as {
      components: {
        schemas: Record<
          string,
          { properties: Record<string, Record<string, unknown>>; required: string[] }
        >;
      };
    };
    const register = spec.components.schemas.RegisterRequest;

    expect(register.required.sort()).toEqual(['email', 'name', 'password']);
    expect(register.properties.password.minLength).toBe(8);
    expect(register.properties.email.format).toBe('email');
    expect(register.properties).not.toHaveProperty('role');
  });
});

describe('docs endpoints', () => {
  it('serves the spec as JSON at /openapi.json', async () => {
    const res = await request(app).get('/openapi.json');

    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.3');
    expect(Object.keys(res.body.paths)).toContain('/auth/login');
  });

  it('serves the Swagger UI page at /docs', async () => {
    const res = await request(app).get('/docs/');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toContain('MedBook API docs');
  });

  it('relaxes the security policy only for /docs, not for the rest of the API', async () => {
    const docs = await request(app).get('/docs/');
    const other = await request(app).get('/openapi.json');

    expect(docs.headers['content-security-policy']).not.toContain('upgrade-insecure-requests');
    expect(other.headers['content-security-policy']).toContain('upgrade-insecure-requests');
  });
});
