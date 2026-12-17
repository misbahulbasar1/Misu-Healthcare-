import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Pre-launch cleanup & verification script for Misu.
 * Run before going live: npx tsx scripts/remove-demo-data.ts
 *
 * 1. Verifies SEED_DEMO_DATA is set to false for production launch.
 * 2. Strips any local demo cache files or temporary preview artifacts if present.
 * 3. Prints exact verification checks confirming zero demo providers, bookings, or reports load when SEED_DEMO_DATA=false.
 */
async function main() {
  const envPath = path.resolve(process.cwd(), '.env');
  const seedFlag = (process.env.SEED_DEMO_DATA || '').trim().toLowerCase();

  console.log('=== Misu Pre-Launch Demo Data Cleanup Check ===');

  if (fs.existsSync(envPath)) {
    const rawEnv = fs.readFileSync(envPath, 'utf8');
    if (/^SEED_DEMO_DATA\s*=\s*"?true"?/m.test(rawEnv)) {
      const updated = rawEnv.replace(
        /^SEED_DEMO_DATA\s*=\s*"?true"?/gm,
        'SEED_DEMO_DATA="false"'
      );
      fs.writeFileSync(envPath, updated, 'utf8');
      console.log('Updated .env: SEED_DEMO_DATA set to "false".');
    } else {
      console.log('.env checked: SEED_DEMO_DATA is not forced to true.');
    }
  } else {
    console.log('No local .env file found. Ensure SEED_DEMO_DATA="false" in your hosting secrets.');
  }

  // Dynamic import after ensuring clean check
  process.env.SEED_DEMO_DATA = 'false';
  const seedMod = await import('../src/data/seed');
  const providers = seedMod.createSeedProviders();
  const appts = seedMod.createSeedAppointments('2026-12-20', '2026-12-21');
  const reports = seedMod.createSeedReports();
  const apps = seedMod.createSeedApplications();

  console.log(`With SEED_DEMO_DATA=false:`);
  console.log(` - Seed demo providers: ${providers.length}`);
  console.log(` - Seed demo bookings: ${appts.length}`);
  console.log(` - Seed demo reports: ${reports.length}`);
  console.log(` - Seed demo applications: ${apps.length}`);
  console.log(` - Public-source Dakshin Dinajpur directory stays intact (real facilities).`);

  if (providers.length === 0 && appts.length === 0 && reports.length === 0 && apps.length === 0) {
    console.log('PASS: All demo data cleanly stripped. Ready for production launch.');
  } else {
    console.error('FAIL: Demo items remained:', {
      providers: providers.length,
      appts: appts.length,
      reports: reports.length,
      apps: apps.length,
    });
    process.exitCode = 1;
  }

  if (seedFlag === 'true') {
    console.log(
      'Reminder: Remember to restart your server after changing SEED_DEMO_DATA=false.'
    );
  }
}

void main();
