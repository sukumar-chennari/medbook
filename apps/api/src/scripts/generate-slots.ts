import { loadEnv } from '../config/env';
import { connectMongo, disconnectMongo } from '../lib/mongo';
import { DoctorProfile } from '../models/doctor-profile';
import { Slot } from '../models/slot';
import { generateSlotsForAllDoctors } from '../services/slot.service';

// Tops up every doctor's slots to cover the next 4 weeks (`make slots`).
// Slots only exist up to 4 weeks ahead, so something must run this regularly. For now that is
// you, by hand; in Phase 4 a background job will run it every night.
// Safe to run any time: slots that already exist are never changed.
async function main(): Promise<void> {
  const env = loadEnv();
  await connectMongo(env.MONGO_URI);
  try {
    await Promise.all([DoctorProfile.init(), Slot.init()]);
    const created = await generateSlotsForAllDoctors();
    console.log(`slots: ${created} new slot(s) created`);
  } finally {
    await disconnectMongo();
  }
}

main().catch((err) => {
  console.error('generate-slots failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
