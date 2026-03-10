/**
 * Seed script — creates initial dev users in MongoDB.
 * Run with: npx tsx backend/src/db/seed.ts
 */
import mongoose from 'mongoose';
import { createHash } from 'crypto';
import { User } from './models/User';

function hashKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

const SEED_USERS = [
  { key: 'sk-dev-free', tier: 'free' as const, email: 'free@test.local' },
  { key: 'sk-dev-pro', tier: 'pro' as const, email: 'pro@test.local' },
  { key: 'sk-dev-team', tier: 'team' as const, email: 'team@test.local' },
];

async function seed() {
  const uri =
    process.env.MONGODB_URI ??
    'mongodb://admin:devpassword@localhost:27017/ai-design-reviewer?authSource=admin';

  console.log('[seed] Connecting to MongoDB...');
  await mongoose.connect(uri);
  console.log('[seed] Connected');

  for (const u of SEED_USERS) {
    const apiKeyHash = hashKey(u.key);
    const existing = await User.findOne({ apiKeyHash });
    if (existing) {
      console.log(`[seed] User ${u.email} (${u.tier}) already exists — skipping`);
      continue;
    }

    await User.create({
      apiKeyHash,
      tier: u.tier,
      email: u.email,
      displayName: `Dev ${u.tier}`,
      isActive: true,
    });
    console.log(`[seed] Created user ${u.email} (${u.tier}) — key: ${u.key}`);
  }

  console.log('[seed] Done!');
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error('[seed] Error:', err);
  process.exit(1);
});
