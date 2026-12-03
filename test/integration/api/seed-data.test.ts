import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { VisitStatuses } from "../../../src/domain/visits/visit.js";
import { seedSampleData } from "../../../src/infrastructure/seeding/sample-data.js";
import { startApp, type TestApp } from "../support/harness.js";

describe("the sample data", () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startApp({ seed: true });
  });

  afterAll(async () => {
    await t.close();
  });

  const items = async (url: string): Promise<any[]> => (await t.client.getOk(`${url}?pageSize=100`)).items;
  const distinct = (values: string[]) => [...new Set(values)].sort();

  it("has visits in every status, with and without an overstay", async () => {
    const visits = await items("/api/visits");
    expect(distinct(visits.map((visit) => visit.status))).toEqual([...VisitStatuses].sort());
    const left = visits.filter((visit) => visit.status === "Left");
    expect(left.filter((visit) => visit.isOverstay)).toHaveLength(1);
    expect(visits.filter((visit) => visit.status === "OnSite" && visit.isOverstay)).toHaveLength(1);
  });

  it("has a full site, refusals and an evacuation", async () => {
    expect((await items("/api/sites")).some((site) => site.onSite === site.maxOccupancy)).toBe(true);
    expect(distinct((await items("/api/denials")).map((denial) => denial.reason))).toEqual(["OnDenyList", "OutsideWindow", "SiteFull"]);
    expect(await items("/api/evacuations")).toMatchObject([{ missing: 0, people: [{ safeBy: "user2" }] }]);
  });

  it("is added only once", async () => {
    expect(await seedSampleData(t.app.servicesAt, t.clock)).toBe(false);
  });

  it.each(["2026-01-01T00:00:00Z", "2028-02-29T23:59:00Z", "2027-12-31T06:00:00Z"])("loads on %s", async (now) => {
    const other = await startApp({ seed: true, now });
    expect((await other.client.getOk("/api/visits")).totalCount).toBe(23);
    await other.close();
  });
});
