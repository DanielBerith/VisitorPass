import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fieldErrors, ok, problem } from "../support/client.js";
import { Guest, Lab, startApp, type TestApp } from "../support/harness.js";

describe("the audit trail", () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  async function audit(query: string): Promise<any[]> {
    return (await t.client.getOk(`/api/audit?${query}&pageSize=100`)).items;
  }

  it("records every status of a visit", async () => {
    t.goTo("10:00");
    const { id } = await t.api.arrive();
    ok(await t.api.as("user2").step(id, "check-out"));
    expect((await audit(`entityType=Visit&entityId=${id}`)).map((e) => [e.summary, e.actor])).toEqual([
      ["Status changed from OnSite to Left", "user2"],
      ["Status changed from Expected to OnSite", "user1"],
      ["Visit created", "user1"],
    ]);
  });

  it("records a check-in that was refused", async () => {
    const { id } = await t.api.register();
    problem(await t.api.as("user3").step(id, "check-in"), 422);
    expect((await audit("actor=user3")).map((e) => [e.summary, e.changes.reason])).toEqual([["Denial created", "OutsideWindow"]]);
  });

  it("records the zones that opened and closed", async () => {
    ok(await t.client.put(`/api/visitor-types/${Guest}`, { name: "Guest", zoneIds: [Lab] }));
    const summaries = (await audit("entityType=ZoneAccess&actor=user1")).map((e) => e.summary);
    expect(summaries.sort()).toEqual(["ZoneAccess created", "ZoneAccess deleted"]);
  });

  it("filters by actor and time, and checks its filters", async () => {
    await t.api.register(1);
    t.clock.set(new Date("2026-03-18T09:00:00Z"));
    ok(await t.api.as("user8").step(1, "cancel"));
    expect(await audit("actor=USER8")).toHaveLength(1);
    expect((await audit("from=2026-03-17")).map((e) => e.actor)).toEqual(["user8"]);
    expect((await audit("entityType=Visit&to=2026-03-17")).map((e) => e.actor)).toEqual(["user1"]);
    expect(fieldErrors(problem(await t.client.get("/api/audit?from=2026-03-20&to=2026-03-10"), 400), "to")).toEqual([
      "Must be on or after from.",
    ]);
  });

  it("calls a request without an actor anonymous", async () => {
    const payload = { name: "Employee 009", email: "host9@example.com" };
    const response = await t.app.server.inject({ method: "POST", url: "/api/hosts", payload });
    expect(response.statusCode).toBe(201);
    expect((await audit("actor=anonymous")).map((e) => e.summary)).toEqual(["Host created"]);
  });
});
