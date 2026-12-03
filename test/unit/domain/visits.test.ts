import { describe, expect, it } from "vitest";
import { newBadgeCode } from "../../../src/domain/visits/badge.js";
import { refusalOf, type Arrival } from "../../../src/domain/visits/check-in.js";
import { Denial } from "../../../src/domain/visits/denial.js";
import { DenyEntry } from "../../../src/domain/people/deny-entry.js";
import { Visit, VisitStatuses } from "../../../src/domain/visits/visit.js";
import { at, brokenRule, details, Lab, Lobby, Now, parties, site, visit, visitorType } from "../support/test-data.js";

describe("a visit", () => {
  const checkIn = (visitor: Visit, others = 0, time = "10:00") =>
    visitor.checkIn({ site: site(), type: visitorType(Lobby, Lab) }, "AAAA-2222", others, at(time));

  it("needs a host, a site and a type that may enter it", () => {
    const { host, site: closed } = parties();
    host.setActive(false, 0);
    closed.setActive(false, 0);
    const register = (overrides: Parameters<typeof parties>[0]) => Visit.register(parties(overrides), details(), Now);
    expect(brokenRule(() => register({ host }))).toBe("host_inactive");
    expect(brokenRule(() => register({ site: closed }))).toBe("site_inactive");
    expect(brokenRule(() => register({ type: visitorType(99) }))).toBe("no_access");
    const type = visitorType(Lobby);
    type.setActive(false);
    expect(brokenRule(() => register({ type }))).toBe("visitor_type_inactive");
    expect(register({}).state).toMatchObject({ siteId: 1, hostId: 2, visitorTypeId: 3, status: "Expected", badgeCode: null });
  });

  it.each([
    ["ends before it starts", "12:00", "11:59", "invalid_window"],
    ["has no length", "12:00", "12:00", "invalid_window"],
    ["is over already", "08:00", "09:00", "window_over"],
  ])("can't have a window that %s", (_name, from, until, code) => {
    expect(brokenRule(() => visit({ expectedFrom: at(from), expectedUntil: at(until) }))).toBe(code);
  });

  it("lasts at most a day", () => {
    const tomorrow = (time: string) => new Date(`2026-03-17T${time}:00Z`);
    expect(visit({ expectedUntil: tomorrow("10:00") }).state.status).toBe("Expected");
    expect(brokenRule(() => visit({ expectedUntil: tomorrow("10:01") }))).toBe("invalid_window");
  });

  it("can change until somebody comes", () => {
    const visitor = visit();
    visitor.change(parties({ type: visitorType(Lab) }), details({ visitorName: " Visitor 002 ", company: "Company A" }), Now);
    expect(visitor.state).toMatchObject({ visitorName: "Visitor 002", company: "Company A", status: "Expected" });
    checkIn(visitor);
    expect(brokenRule(() => visitor.change(parties(), details(), Now))).toBe("not_expected");
  });

  it("gives a badge for the zones of the type", () => {
    const visitor = visit();
    checkIn(visitor);
    expect(visitor.state).toMatchObject({ status: "OnSite", badgeCode: "AAAA-2222", zones: ["Lobby", "Lab"], checkedInAt: at("10:00") });
    expect(visitor.dequeueEvents()).toEqual([
      { type: "VisitorCheckedIn", occurredAt: at("10:00"), visitId: visitor.id, siteCode: "HQ", badgeCode: "AAAA-2222" },
    ]);
  });

  it("announces that the site is full", () => {
    const visitor = visit();
    checkIn(visitor, 1);
    expect(visitor.dequeueEvents()[1]).toEqual({ type: "SiteAtCapacity", occurredAt: at("10:00"), siteCode: "HQ", maxOccupancy: 2 });
  });

  it("remembers that somebody stayed too long", () => {
    const [inTime, late] = [visit(), visit()];
    for (const [visitor, time] of [
      [inTime, "12:00"],
      [late, "12:01"],
    ] as const) {
      checkIn(visitor);
      visitor.checkOut(at(time));
    }
    expect([inTime.state.isOverstay, late.state.isOverstay]).toEqual([false, true]);
    expect(late.state).toMatchObject({ status: "Left", checkedOutAt: at("12:01"), badgeCode: "AAAA-2222" });
  });

  it("is flagged once when its window is over", () => {
    const [present, absent] = [visit(), visit()];
    checkIn(present);
    present.dequeueEvents();
    for (const visitor of [present, present, absent]) {
      visitor.expire(at("12:30"));
    }
    expect([present.state, absent.state]).toMatchObject([
      { status: "OnSite", isOverstay: true },
      { status: "Missed", isOverstay: false },
    ]);
    expect(present.dequeueEvents()).toEqual([
      { type: "VisitorOverstayed", occurredAt: at("12:30"), visitId: present.id, siteId: 1, expectedUntil: at("12:00") },
    ]);
    expect(absent.dequeueEvents()).toEqual([]);
  });

  it("can be extended while somebody is there", () => {
    const visitor = visit();
    expect(brokenRule(() => visitor.extend(at("14:00"), Now))).toBe("not_on_site");
    checkIn(visitor);
    visitor.expire(at("12:30"));
    expect(brokenRule(() => visitor.extend(at("12:15"), at("12:30")))).toBe("window_over");
    visitor.extend(at("14:00"), at("12:30"));
    expect(visitor.state).toMatchObject({ expectedUntil: at("14:00"), isOverstay: false });
  });

  it.each([
    ["Expected", "Left"],
    ["OnSite", "Cancelled"],
    ["Left", "OnSite"],
    ["Missed", "OnSite"],
    ["Cancelled", "Expected"],
  ] as const)("can't go from %s to %s", (from, to) => {
    expect(() => Visit.Transitions.ensureCanTransition(from, to)).toThrow(`Visit cannot move from ${from} to ${to}.`);
    expect(VisitStatuses).toContain(to);
  });
});

describe("a check-in", () => {
  const banned = DenyEntry.add({ email: "visitor1@example.com", reason: "Theft", siteId: null, until: null }, "user1", Now);
  const other = (email: string) => visit({ email });
  const refusal = (time: string, arrival: Partial<Arrival> = {}) =>
    refusalOf(visit(), { site: site(), type: visitorType(Lobby), isEvacuated: false, onSite: [], denied: [], ...arrival }, at(time))
      ?.reason;

  it.each([
    ["09:59", "OutsideWindow"],
    ["10:00", undefined],
    ["12:00", undefined],
    ["12:01", "OutsideWindow"],
  ])("at %s is refused for %s", (time, reason) => {
    expect(refusal(time)).toBe(reason);
  });

  it("is refused for somebody on the deny list", () => {
    expect(refusal("10:00", { denied: [banned] })).toBe("OnDenyList");
  });

  it("is refused when the visitor type lost its zones", () => {
    expect(refusal("10:00", { type: visitorType(99) })).toBe("NoAccess");
  });

  it("is refused when the site is full", () => {
    expect(refusal("10:00", { onSite: [other("a@example.com")] })).toBeUndefined();
    expect(refusal("10:00", { onSite: [other("a@example.com"), other("b@example.com")] })).toBe("SiteFull");
  });

  it("is refused for somebody who is there already, and during an evacuation", () => {
    expect(refusal("10:00", { onSite: [other("VISITOR1@example.com")] })).toBe("AlreadyOnSite");
    expect(refusal("10:00", { isEvacuated: true })).toBe("Evacuation");
  });

  it("is announced when it is refused", () => {
    const visitor = visit();
    const denial = Denial.of(visitor, site(), { reason: "SiteFull", message: "HQ is full." }, "user1", Now);
    expect(denial.dequeueEvents()).toEqual([
      { type: "CheckInDenied", occurredAt: Now, visitId: visitor.id, siteCode: "HQ", reason: "SiteFull" },
    ]);
  });
});

it("badge codes have no letters or digits that look alike", () => {
  const codes = Array.from({ length: 200 }, newBadgeCode);
  expect(codes.every((code) => /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(code))).toBe(true);
  expect(new Set(codes).size).toBe(200);
});
