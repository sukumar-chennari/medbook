import { randomUUID } from 'node:crypto';
import os from 'node:os';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

// Where do tests get a database?
//
//  1. Inside Docker (make test): TEST_MONGO_URI points at the real "mongo" container.
//     Each test file gets its OWN database with a random name, and drops it at the end,
//     so tests never touch the app's data and never disturb each other.
//     (The temporary database below cannot run there: there is no MongoDB build for Alpine.)
//
//  2. On your Mac without Docker: a real, temporary MongoDB started inside the test process.
let server: MongoMemoryServer | undefined;
let externalDbName: string | undefined;

// Several test files start their own temporary MongoDB at the same time, and two of them can
// pick the same random port by bad luck ("Port already in use"). If that happens, just try again.
async function createServerWithRetry(attempts = 5): Promise<MongoMemoryServer> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await MongoMemoryServer.create();
    } catch (err) {
      if (attempt >= attempts) throw err;
    }
  }
}

export async function startTestDb(): Promise<void> {
  // The MongoDB driver loads Node's "os" module with a dynamic import(), which Jest's sandbox
  // cannot do. Without this option the driver sends an empty handshake and the server rejects it
  // ("Missing required sub-document 'driver'"). We hand it "os" directly. Tests only.
  const runtimeAdapters = { os };

  const externalUri = process.env.TEST_MONGO_URI;
  if (externalUri) {
    externalDbName = `medbook_test_${randomUUID().slice(0, 8)}`;
    await mongoose.connect(externalUri, { dbName: externalDbName, runtimeAdapters });
    return;
  }

  server = await createServerWithRetry();
  await mongoose.connect(server.getUri(), { runtimeAdapters });
}

export async function clearTestDb(): Promise<void> {
  const collections = await mongoose.connection.db!.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));
}

export async function stopTestDb(): Promise<void> {
  // Safety: only ever drop a database that this helper created itself.
  if (externalDbName?.startsWith('medbook_test_')) {
    await mongoose.connection.dropDatabase();
  }
  await mongoose.disconnect();
  await server?.stop();
}

// The first run downloads a mongod binary (one time), so allow extra time.
export const DB_START_TIMEOUT_MS = 180_000;
