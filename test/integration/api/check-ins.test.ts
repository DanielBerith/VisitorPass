import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { created, ok, problem } from "../support/client.js";
import { at, Hq, Lab, startApp, type TestApp } from "../support/harness.js";

describe("check-ins", () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  const refused = async (visitId: number): Promise<string> => {
    const body = problem(await t.api.step(visitId, "check-in"), 422);
    expect(body.code).toBe("check_in_denied");
    return body.reason;
  };

  it("give a badge for the zones of the visitor type", async () => {
    const { id } = await t.api.register();
    t.goTo("10:05");
    const visit = ok(await t.api.as("user2").step(id, "check-in"));
    expect(visit).toMatchObject({ status: "OnSite", zones: ["Lobby"], checkedInAt: at("10:05"), isOverstay: false });
    expect(t.events.received("VisitorCheckedIn")).toMatchObject([{ visitId: id, siteCode: "HQ", badgeCode: visit.badgeCode }]);
    expect(await t.client.getOk(`/api/badges/${visit.badgeCode.toLowerCase()}`)).toEqual(visit);
    problem(await t.api.step(id, "check-in"), 409);
    t.goTo("11:00");
    const left = ok(await t.client.post(`/api/badges/${visit.badgeCode}/check-out`));
    expect(left).toMatchObject({ status: "Left", checkedOutAt: at("11:00"), isOverstay: false });
    problem(await t.api.step(id, "check-out"), 409);
  });

  it("keep the zones of a badge when the visitor type changes", async () => {
    t.goTo("10:00");
    const { id } = await t.api.arrive();
    ok(await t.client.put("/api/visitor-types/1", { name: "Guest", zoneIds: [Lab] }));
    expect((await t.client.getOk(`/api/visits/${id}`)).zones).toEqual(["Lobby"]);
    expect((await t.api.arrive(2)).zones).toEqual(["Lab"]);
    const { id: late } = await t.api.register(3);
    ok(await t.client.put("/api/visitor-types/1", { name: "Guest", zoneIds: [] }));
    expect(await refused(late)).toBe("NoAccess");
  });

  it("are refused outside the window, and recorded", async () => {
    const { id } = await t.api.register();
    expect(await refused(id)).toBe("OutsideWindow");
    expect(t.events.received("CheckInDenied")).toMatchObject([{ visitId: id, siteCode: "HQ", reason: "OutsideWindow" }]);
    expect((await t.client.getOk("/api/denials")).items).toEqual([
      {
        id: 1,
        visitId: id,
        visitorName: "Visitor 001",
        siteId: Hq,
        siteCode: "HQ",
        reason: "OutsideWindow",
        deniedAt: at("09:00"),
        deniedBy: "user1",
      },
    ]);
    expect((await t.client.getOk(`/api/visits/${id}`)).status).toBe("Expected");
    t.goTo("10:00");
    ok(await t.api.step(id, "check-in"));
  });

  it("are refused for somebody on the deny list, until it is lifted", async () => {
    const { id } = await t.api.register();
    const entry = created(await t.client.post("/api/deny-list", { email: "VISITOR1@example.com", reason: "Theft" }));
    t.goTo("10:00");
    expect(await refused(id)).toBe("OnDenyList");
    expect(ok(await t.client.post(`/api/deny-list/${entry.id}/lift`)).liftedOn).toBe("2026-03-16");
    ok(await t.api.step(id, "check-in"));
  });

  it("are refused when the site is full", async () => {
    const { id } = await t.api.register(3);
    t.goTo("10:00");
    const first = await t.api.arrive(1);
    expect(t.events.received("SiteAtCapacity")).toEqual([]);
    await t.api.arrive(2);
    expect(t.events.received("SiteAtCapacity")).toMatchObject([{ siteCode: "HQ", maxOccupancy: 2 }]);
    expect(await refused(id)).toBe("SiteFull");
    ok(await t.api.step(first.id, "check-out"));
    ok(await t.api.step(id, "check-in"));
    expect((await t.client.getOk("/api/denials?reason=sitefull&siteId=1&from=2026-03-16&to=2026-03-16")).totalCount).toBe(1);
    expect((await t.client.getOk("/api/denials?visitId=99")).totalCount).toBe(0);
  });

  it("are refused for somebody who is already on site", async () => {
    t.goTo("10:00");
    await t.api.arrive(1);
    expect(await refused((await t.api.register(1)).id)).toBe("AlreadyOnSite");
  });

  it("are followed by an overstay when nobody checks out", async () => {
    const { id: missed } = await t.api.register(2);
    t.goTo("10:00");
    const { id } = await t.api.arrive(1);
    t.goTo("12:00");
    expect(await t.api.checkOverstays()).toEqual({ overstays: [], missed: [] });
    t.goTo("12:01");
    expect(await t.api.checkOverstays()).toEqual({ overstays: [id], missed: [missed] });
    expect(await t.api.checkOverstays()).toEqual({ overstays: [], missed: [] });
    expect(t.events.received("VisitorOverstayed")).toMatchObject([{ visitId: id, siteId: Hq }]);
    expect(await refusedMissed(missed)).toBe(409);
    expect(ok(await t.api.step(id, "extend", { until: at("13:00") }))).toMatchObject({ expectedUntil: at("13:00"), isOverstay: false });
    t.goTo("13:30");
    expect((await t.api.checkOverstays()).overstays).toEqual([id]);
  });

  const refusedMissed = async (id: number): Promise<number> => (await t.api.step(id, "check-in")).status;
});

describe("an evacuation", () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
    t.goTo("10:00");
  });

  afterEach(async () => {
    await t.close();
  });

  it("starts from a list of everybody on site", async () => {
    const second = await t.api.arrive(2, { company: "Company A" });
    const first = await t.api.arrive(1);
    await t.api.register(3);
    const list = await t.client.getOk("/api/sites/1/on-site");
    expect(list).toMatchObject({ siteCode: "HQ", at: at("10:00"), count: 2 });
    expect(list.people[0]).toEqual({
      visitId: first.id,
      visitorName: "Visitor 001",
      company: null,
      hostName: "Employee 001",
      badgeCode: first.badgeCode,
      zones: ["Lobby"],
      checkedInAt: at("10:00"),
      isOverstay: false,
    });
    const response = await t.app.server.inject({ method: "GET", url: "/api/sites/1/on-site/export" });
    expect(response.body.split("\r\n")).toEqual([
      "Visitor,Company,Host,Badge,Zones,Checked in",
      `Visitor 001,,Employee 001,${first.badgeCode},Lobby,${at("10:00")}`,
      `Visitor 002,Company A,Employee 001,${second.badgeCode},Lobby,${at("10:00")}`,
      "",
    ]);
  });

  it("is a roll call during which nobody comes in", async () => {
    const [first, second] = [await t.api.arrive(1), await t.api.arrive(2)];
    const late = await t.api.register(3);
    const response = await t.client.post("/api/sites/1/evacuations");
    const { id, missing } = created(response);
    expect([missing, response.location]).toEqual([2, `/api/evacuations/${id}`]);
    problem(await t.client.post("/api/sites/1/evacuations"), 409);
    expect(problem(await t.api.step(late.id, "check-in"), 422).reason).toBe("Evacuation");
    t.goTo("10:10");
    const safe = ok(await t.client.as("user2").post(`/api/evacuations/${id}/safe/${first.id}`));
    expect(safe.missing).toBe(1);
    expect(safe.people.map((person: any) => [person.visitId, person.safeAt, person.safeBy])).toEqual([
      [second.id, null, null],
      [first.id, at("10:10"), "user2"],
    ]);
    expect(problem(await t.client.post(`/api/evacuations/${id}/safe/${late.id}`), 422).code).toBe("not_on_list");
    expect((await t.client.getOk("/api/evacuations?isRunning=true&siteId=1")).totalCount).toBe(1);
    expect(ok(await t.client.post(`/api/evacuations/${id}/end`)).endedAt).toBe(at("10:10"));
    expect((await t.client.getOk("/api/evacuations?isRunning=true")).totalCount).toBe(0);
    expect(await t.client.getOk(`/api/evacuations/${id}`)).toMatchObject({ missing: 1, startedBy: "user1" });
    expect((await t.client.getOk("/api/evacuations?isRunning=false")).totalCount).toBe(1);
  });
});
