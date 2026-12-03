import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fieldErrors, problem } from "../support/client.js";
import { startApp, type TestApp } from "../support/harness.js";

describe("problem responses", () => {
  let t: TestApp;

  beforeAll(async () => {
    t = await startApp();
  });

  afterAll(async () => {
    await t.close();
  });

  it.each([
    "/api/sites/99999",
    "/api/sites/99999/on-site",
    "/api/sites/abc",
    "/api/hosts/99999",
    "/api/hosts/99999/visits",
    "/api/visitor-types/99999",
    "/api/visits/99999",
    "/api/evacuations/99999",
    "/api/badges/AAAA-2222",
  ])("say %s was not found", async (url) => {
    expect(problem(await t.client.get(url), 404).detail).toMatch(/was not found\.$/);
  });

  it("say no endpoint answers an unknown route", async () => {
    expect(problem(await t.client.get("/api/nothing-here"), 404).detail).toBe("No endpoint answers GET /api/nothing-here.");
  });

  it.each([
    ["/api/sites", '{"code":'],
    ["/api/visits", "[1,2]"],
  ])("call an unreadable body sent to %s a bad request", async (url, payload) => {
    problem(await t.client.raw("POST", url, payload), 400);
  });

  it("refuse a body that is not JSON", async () => {
    problem(await t.client.raw("POST", "/api/sites", "code=HQ", "application/x-www-form-urlencoded"), 415);
  });

  it.each([
    ["/api/sites?isActive=maybe", "isActive"],
    ["/api/visits?status=Lost", "status"],
    ["/api/visits?from=2026-03-02&to=2026-03-01", "to"],
    ["/api/hosts/1/visits?from=2026-02-30", "from"],
    ["/api/deny-list?siteId=0", "siteId"],
    ["/api/denials?reason=Mood", "reason"],
    ["/api/evacuations?pageSize=101", "pageSize"],
    ["/api/visit-totals?by=Zone", "by"],
    ["/api/visit-totals?from=2026-03-02&to=2026-03-01", "to"],
    ["/api/audit?action=Moved", "action"],
  ])("name the field of a wrong filter in %s", async (url, field) => {
    expect(fieldErrors(problem(await t.client.get(url), 400), field)).not.toEqual([]);
  });

  it("give a code and a message for a broken rule", async () => {
    const { id } = await t.api.register();
    expect(problem(await t.api.step(id, "check-in"), 422)).toMatchObject({
      status: 422,
      title: "A business rule was broken.",
      code: "check_in_denied",
      reason: "OutsideWindow",
      detail: "The visitor is expected from 2026-03-16T10:00:00.000Z until 2026-03-16T12:00:00.000Z.",
    });
  });
});
