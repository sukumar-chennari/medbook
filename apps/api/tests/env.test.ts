import { loadEnv, loadWorkerEnv } from '../src/config/env';

const valid = {
  MONGO_URI: 'mongodb://x',
  REDIS_URL: 'redis://y',
  SMTP_URL: 'smtp://z',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
};

describe('loadEnv', () => {
  it('applies defaults and converts PORT to a number', () => {
    const env = loadEnv({ ...valid, PORT: '5000' });

    expect(env.PORT).toBe(5000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.ACCESS_TOKEN_TTL_MINUTES).toBe(15);
    expect(env.REFRESH_TOKEN_TTL_DAYS).toBe(7);
    expect(env.TRUST_PROXY_HOPS).toBe(0);
  });

  it('throws when a required variable is missing, naming it but not leaking values', () => {
    const source = { ...valid, REDIS_URL: 'redis://secret-password@y', MONGO_URI: undefined };

    expect(() => loadEnv(source)).toThrow(/MONGO_URI/);
    expect(() => loadEnv(source)).not.toThrow(/secret-password/);
  });

  it('rejects a JWT secret shorter than 32 characters', () => {
    expect(() => loadEnv({ ...valid, JWT_ACCESS_SECRET: 'too-short' })).toThrow(
      /JWT_ACCESS_SECRET/,
    );
  });

  it('takes a public path only in the form /api', () => {
    expect(loadEnv(valid).PUBLIC_PATH).toBe('');
    expect(loadEnv({ ...valid, PUBLIC_PATH: '/api' }).PUBLIC_PATH).toBe('/api');
    for (const wrong of ['api', '/api/', '/', 'https://x.example/api']) {
      expect(() => loadEnv({ ...valid, PUBLIC_PATH: wrong })).toThrow(/PUBLIC_PATH/);
    }
  });
});

describe('loadWorkerEnv', () => {
  it('starts without the secret that signs tokens, and does not pass it on', () => {
    const { JWT_ACCESS_SECRET, ...withoutSecret } = valid;

    expect(loadWorkerEnv(withoutSecret).SMTP_URL).toBe('smtp://z');
    expect(JSON.stringify(loadWorkerEnv(valid))).not.toContain(JWT_ACCESS_SECRET);
    expect(() => loadWorkerEnv({ ...valid, SMTP_URL: undefined })).toThrow(/SMTP_URL/);
  });
});
