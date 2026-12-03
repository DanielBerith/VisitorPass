import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { created, fieldErrors, ok, problem } from "../support/client.js";
import { at, Guest, Host1, Hq, startApp, type TestApp } from "../support/harness.js";

describe("visits", () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it("are registered beforehand", async () => {
    const response = await t.client.post("/api/visits", t.api.visitRequest(1, { company: "Company A" }));
    const visit = created(response);
    expect(response.location).toBe(`/api/visits/${visit.id}`);
    expect(visit).toEqual({
      id: 1,
      siteId: Hq,
      siteCode: "HQ",
      hostId: Host1,
      hostName: "Employee 001",
      visitorTypeId: Guest,
      visitorTypeCode: "GUEST",
      visitorName: "Visitor 001",
      email: "visitor1@example.com",
      company: "Company A",
      expectedFrom: at("10:00"),
      expectedUntil: at("12:00"),
      status: "Expected",
      badgeCode: null,
      zones: [],
      checkedInAt: null,
      checkedOutAt: null,
      isOverstay: false,
    });
    expect(await t.client.getOk("/api/visits/1")).toEqual(visit);
    const wrong = t.api.visitRequest(1, { email: "nobody", hostId: 0, expectedFrom: "10:00" });
    expect(Object.keys(problem(await t.client.post("/api/visits", wrong), 400).errors)).toEqual(["email", "hostId", "expectedFrom"]);
    problem(await t.client.post("/api/visits", t.api.visitRequest(1, { hostId: 99 })), 404);
    expect(problem(await t.client.post("/api/visits", t.api.visitRequest(1, { expectedUntil: at("09:30") })), 422).code).toBe(
      "invalid_window",
    );
  });

  it("can be changed and cancelled before somebody comes", async () => {
    const { id } = await t.api.register();
    const changed = ok(await t.client.put(`/api/visits/${id}`, t.api.visitRequest(2, { expectedUntil: at("15:00") })));
    expect(changed).toMatchObject({ visitorName: "Visitor 002", expectedUntil: at("15:00") });
    expect(ok(await t.api.step(id, "cancel")).status).toBe("Cancelled");
    expect(problem(await t.client.put(`/api/visits/${id}`, t.api.visitRequest()), 422).code).toBe("not_expected");
    problem(await t.api.step(id, "cancel"), 409);
  });

  it("are registered for a group at once", async () => {
    const { visitorName: _name, email: _email, ...appointment } = t.api.visitRequest();
    const register = (...names: string[]) => {
      const visitors = names.map((visitorName, i) => ({ visitorName, email: `visitor${i}@example.com` }));
      return t.client.post("/api/group-visits", { ...appointment, visitors });
    };
    const visits = created(await register("Visitor 001", "Visitor 002"));
    expect(visits.map((visit: any) => [visit.id, visit.visitorName])).toEqual([
      [1, "Visitor 001"],
      [2, "Visitor 002"],
    ]);
    expect(fieldErrors(problem(await register(), 400), "visitors")).toEqual(["Give at least one visitor."]);
    expect(fieldErrors(problem(await register("Visitor 003", ""), 400), "visitors[1].visitorName")).toEqual(["Required."]);
    expect((await t.client.getOk("/api/visits")).totalCount).toBe(2);
  });

  it("make a history per site and host", async () => {
    const { id: otherSite } = created(
      await t.client.post("/api/sites", { code: "PLANT", name: "Sample Site 2", maxOccupancy: 5, zones: ["Gate"] }),
    );
    ok(await t.client.put(`/api/visitor-types/${Guest}`, { name: "Guest", zoneIds: [1, 3] }));
    const { id: otherHost } = created(await t.client.post("/api/hosts", { name: "Employee 002", email: "host2@example.com" }));
    await t.api.register(1);
    await t.api.register(2, { siteId: otherSite });
    await t.api.register(3, { hostId: otherHost, expectedFrom: at("10:00", "2026-03-18"), expectedUntil: at("11:00", "2026-03-18") });
    await t.api.step(1, "cancel");
    const ids = async (path: string) => (await t.client.getOk(`/api/${path}`)).items.map((visit: any) => visit.id);
    expect(await ids("visits")).toEqual([3, 2, 1]);
    expect(await ids(`sites/${Hq}/visits`)).toEqual([3, 1]);
    expect(await ids(`sites/${Hq}/visits?status=cancelled`)).toEqual([1]);
    expect(await ids(`hosts/${Host1}/visits`)).toEqual([2, 1]);
    expect(await ids(`hosts/${otherHost}/visits?from=2026-03-18&to=2026-03-18`)).toEqual([3]);
    expect(await ids(`visits?siteId=${otherSite}&hostId=${Host1}&to=2026-03-17`)).toEqual([2]);
    expect(await ids("visits?search=visitor3@")).toEqual([3]);
    expect(await ids("visits?isOverstay=true")).toEqual([]);
    problem(await t.client.get("/api/sites/99/visits"), 404);
  });

  it("are totalled per site and host", async () => {
    await t.api.register(3);
    await t.api.step((await t.api.register(4)).id, "cancel");
    t.goTo("10:00");
    const [first, second] = [await t.api.arrive(1), await t.api.arrive(2)];
    t.goTo("11:00");
    ok(await t.api.step(first.id, "check-out"));
    t.goTo("12:30");
    await t.api.checkOverstays();
    ok(await t.api.step(second.id, "check-out"));
    const totals = { id: 1, visits: 2, missed: 1, cancelled: 1, overstays: 1, averageMinutes: 105 };
    expect((await t.client.getOk("/api/visit-totals")).items).toEqual([{ ...totals, name: "Sample Site 1" }]);
    expect((await t.client.getOk("/api/visit-totals?by=host")).items).toEqual([{ ...totals, name: "Employee 001" }]);
    expect((await t.client.getOk("/api/visit-totals?to=2026-03-15")).items).toEqual([]);
  });
});
