import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ConflictError } from "../../../src/application/common/errors.js";
import { found, type Repositories } from "../../../src/application/repositories.js";
import { Evacuation } from "../../../src/domain/sites/evacuation.js";
import { Site } from "../../../src/domain/sites/site.js";
import { Denial } from "../../../src/domain/visits/denial.js";
import { EventDispatcher } from "../../../src/infrastructure/events/event-dispatcher.js";
import { applyMigrations, openDatabase, type AppDatabase } from "../../../src/infrastructure/persistence/database.js";
import { createRepositories } from "../../../src/infrastructure/persistence/repositories.js";
import { SqliteUnitOfWork } from "../../../src/infrastructure/persistence/unit-of-work.js";
import { ManualClock } from "../../../src/infrastructure/time/clocks.js";
import { visit } from "../../unit/support/test-data.js";
import { EventRecorder } from "../support/client.js";
import { StartTime } from "../support/harness.js";

const site = (code: string) => Site.create(code, "Sample Site 1", 5, []);

describe("the unit of work", () => {
  let database: AppDatabase;
  let uow: SqliteUnitOfWork<Repositories>;
  let recorder: EventRecorder;

  beforeEach(async () => {
    database = openDatabase(":memory:");
    applyMigrations(database);
    const events = new EventDispatcher();
    recorder = new EventRecorder();
    events.register("CheckInDenied", recorder.handle);
    uow = new SqliteUnitOfWork<Repositories>(database, new ManualClock(StartTime), events, createRepositories);
    await uow.write("user1", (tx) => void tx.sites.add(site("HQ")));
  });

  afterEach(() => {
    database.close();
  });

  const audits = () => uow.read((tx) => tx.audit.list({}).totalCount);

  it("undoes everything when the work fails", async () => {
    const work = uow.write("user1", (tx) => {
      const added = tx.sites.add(site("PLANT"));
      tx.save();
      tx.evacuations.add(Evacuation.start(added, [], "user1", StartTime));
      tx.save();
      throw new Error("Stopped halfway.");
    });
    await expect(work).rejects.toThrow("Stopped halfway.");
    expect(uow.read((tx) => [tx.sites.codeTaken("PLANT"), tx.evacuations.list({}).totalCount])).toEqual([false, 0]);
    expect(audits()).toBe(1);
  });

  it("refuses a record that points nowhere, and doesn't announce it", async () => {
    const refusal = { reason: "SiteFull", message: "HQ is full." } as const;
    const work = uow.write("user1", (tx) => void tx.denials.add(Denial.of(visit(), site("HQ"), refusal, "user1", StartTime)));
    await expect(work).rejects.toThrow();
    expect([uow.read((tx) => tx.denials.list({}).totalCount), recorder.events]).toEqual([0, []]);
  });

  it("refuses to save over a newer version", async () => {
    const work = uow.write("user1", (tx) => {
      const loaded = found(tx.sites.get(1), "Site", 1);
      database.db.run(sql`update sites set version = version + 1 where id = 1`);
      loaded.change("Sample Site 01", 5);
    });
    await expect(work).rejects.toThrow(ConflictError);
    expect(uow.read((tx) => tx.sites.get(1)?.state.name)).toBe("Sample Site 1");
  });

  it("reports a duplicate key as a conflict", async () => {
    const work = uow.write("user1", (tx) => void tx.sites.add(site("HQ")));
    await expect(work).rejects.toThrow("A record with the same key already exists.");
  });

  it("writes nothing for a record that did not change", async () => {
    await uow.write("user1", (tx) => found(tx.sites.get(1), "Site", 1).change("Sample Site 1", 5));
    expect([audits(), uow.read((tx) => tx.sites.get(1)?.version)]).toEqual([1, 1]);
  });

  it("gives one instance per record in a transaction", () => {
    uow.read((tx) => expect(tx.sites.get(1)).toBe(tx.sites.list({}).items[0]));
  });
});
