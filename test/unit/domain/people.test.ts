import { describe, expect, it } from "vitest";
import { DenyEntry, type DenyDetails } from "../../../src/domain/people/deny-entry.js";
import { brokenRule, host, Lab, Lobby, Now, site, visitorType } from "../support/test-data.js";

describe("a visitor type", () => {
  it("may enter some of the zones of a site", () => {
    expect(visitorType(Lab, 99).zonesAt(site())).toEqual(["Lab"]);
    expect(visitorType().zonesAt(site())).toEqual([]);
  });

  it("keeps the access it had when its zones change", () => {
    const type = visitorType(Lobby);
    type.access[0]?.assignId(50);
    type.change("Guests", [Lab, Lobby, Lab]);
    expect(type.access.map((access) => [access.id, access.state.zoneId])).toEqual([
      [0, Lab],
      [50, Lobby],
    ]);
  });
});

describe("a host", () => {
  it("has an email in lower case", () => {
    const person = host();
    person.change({ name: "Employee 01", email: "Host1@Example.com", department: " " });
    expect(person.state).toMatchObject({ name: "Employee 01", email: "host1@example.com", department: null });
  });

  it("stays active as long as there are visitors", () => {
    const person = host();
    expect(() => person.setActive(false, 1)).toThrow("Employee 001 still has 1 visitors.");
    person.setActive(false, 0);
    expect(brokenRule(() => person.ensureActive())).toBe("host_inactive");
  });
});

describe("an entry on the deny list", () => {
  const entry = (details: Partial<DenyDetails> = {}) =>
    DenyEntry.add({ email: "Visitor1@example.com", reason: "Theft", siteId: null, until: null, ...details }, "user1", Now);

  it.each([
    ["at every site", {}, 1, "2030-01-01", true],
    ["at its own site", { siteId: 1 }, 1, "2026-03-16", true],
    ["not at another site", { siteId: 1 }, 2, "2026-03-16", false],
    ["on its last day", { until: "2026-03-20" }, 1, "2026-03-20", true],
    ["not after it", { until: "2026-03-20" }, 1, "2026-03-21", false],
  ])("counts %s", (_name, details, siteId, date, counts) => {
    expect(entry(details).countsAt(siteId, date)).toBe(counts);
  });

  it("can be lifted once", () => {
    const lifted = entry();
    expect(lifted.state).toMatchObject({ email: "visitor1@example.com", addedOn: "2026-03-16", addedBy: "user1" });
    lifted.lift(Now);
    expect(lifted.countsAt(1, "2026-03-16")).toBe(false);
    expect(brokenRule(() => lifted.lift(Now))).toBe("already_lifted");
  });

  it("can't end before it starts", () => {
    expect(brokenRule(() => entry({ until: "2026-03-15" }))).toBe("date_in_past");
  });
});
