import { SystemActor } from "../application/common/ports.js";
import type { CheckInDenied } from "../domain/visits/denial.js";
import type { SiteAtCapacity, VisitorCheckedIn, VisitorOverstayed } from "../domain/visits/visit.js";
import { IntervalJob } from "../infrastructure/jobs/interval-job.js";
import { applyMigrations, openDatabase } from "../infrastructure/persistence/database.js";
import { seedSampleData } from "../infrastructure/seeding/sample-data.js";
import { SystemClock } from "../infrastructure/time/clocks.js";
import { buildApp } from "./app.js";
import { readBoolean, readInteger, readText } from "./settings.js";

const env = process.env;
const port = readInteger(env, "PORT", 5103, 1, 65535);
const host = readText(env, "HOST", "127.0.0.1");
const databasePath = readText(env, "DATABASE_PATH", "visitorpass.db");
const seed = readBoolean(env, "SEED_SAMPLE_DATA", true);
const seconds = readInteger(env, "OVERSTAY_CHECK_SECONDS", 60, 1, 3_600);
const level = readText(env, "LOG_LEVEL", "info");

const database = openDatabase(databasePath);
applyMigrations(database);
const clock = new SystemClock();
const { server, services, events, servicesAt } = buildApp({ database, clock, logger: { level } });

if (seed) {
  const seeded = await seedSampleData(servicesAt, clock);
  server.log.info(seeded ? "Sample data added." : "Sample data already present.");
}

events.register<VisitorCheckedIn>("VisitorCheckedIn", (e) => server.log.info(`Visit ${e.visitId} is on site at ${e.siteCode}.`));
events.register<CheckInDenied>("CheckInDenied", (e) => server.log.info(`Visit ${e.visitId} was refused at ${e.siteCode}: ${e.reason}.`));
events.register<SiteAtCapacity>("SiteAtCapacity", (e) => server.log.info(`${e.siteCode} is full with ${e.maxOccupancy} visitors.`));
events.register<VisitorOverstayed>("VisitorOverstayed", (e) =>
  server.log.info(`Visit ${e.visitId} should have ended at ${e.expectedUntil.toISOString()}.`),
);

const job = new IntervalJob({
  name: "Overstay check",
  clock,
  seconds,
  work: async () => {
    const { overstays, missed } = await services.checkIns.flagOverstays(SystemActor);
    return overstays.length + missed.length === 0 ? null : `overstays: ${overstays.length}, missed visits: ${missed.length}`;
  },
  logger: { info: (message) => server.log.info(message), error: (message, error) => server.log.error({ err: error }, message) },
});
job.start();
server.addHook("onClose", async () => job.stop());

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void server.close().then(() => process.exit(0));
  });
}

await server.listen({ port, host });
