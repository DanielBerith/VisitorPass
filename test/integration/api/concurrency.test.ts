import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startApp, type TestApp } from "../support/harness.js";

describe("requests at the same moment", () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  const statuses = (responses: { status: number }[]) => responses.map((response) => response.status).sort();

  it("never let in more visitors than a site takes", async () => {
    const visits = [await t.api.register(1), await t.api.register(2), await t.api.register(3)];
    t.goTo("10:00");
    expect(statuses(await Promise.all(visits.map((visit) => t.api.step(visit.id, "check-in"))))).toEqual([200, 200, 422]);
    expect((await t.client.getOk("/api/sites/1")).onSite).toBe(2);
  });

  it("check a visitor in once", async () => {
    const { id } = await t.api.register();
    t.goTo("10:00");
    expect(statuses(await Promise.all([t.api.step(id, "check-in"), t.api.step(id, "check-in")]))).toEqual([200, 409]);
    expect(t.events.received("VisitorCheckedIn")).toHaveLength(1);
  });

  it("start one evacuation", async () => {
    const start = () => t.client.post("/api/sites/1/evacuations");
    expect(statuses(await Promise.all([start(), start()]))).toEqual([201, 409]);
  });
});
