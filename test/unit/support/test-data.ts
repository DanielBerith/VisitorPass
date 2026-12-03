import { expect } from "vitest";
import { BusinessRuleError } from "../../../src/domain/common/errors.js";
import { Host } from "../../../src/domain/people/host.js";
import { VisitorType } from "../../../src/domain/people/visitor-type.js";
import { Site } from "../../../src/domain/sites/site.js";
import { Visit, type VisitDetails, type VisitParties } from "../../../src/domain/visits/visit.js";

/** Monday 16 March 2026, 09:00 UTC. */
export const Now = new Date("2026-03-16T09:00:00Z");
export const [Lobby, Lab] = [11, 12];

export function at(time: string): Date {
  return new Date(`2026-03-16T${time}:00Z`);
}

/** A site with a lobby and a lab that takes two visitors. */
export function site(maxOccupancy = 2): Site {
  const created = Site.create("HQ", "Sample Site 1", maxOccupancy, ["Lobby", "Lab"]);
  created.assignId(1);
  created.zones.forEach((zone, i) => zone.assignId([Lobby, Lab][i] ?? 0));
  return created;
}

export function host(): Host {
  const created = Host.create({ name: "Employee 001", email: "host1@example.com", department: null });
  created.assignId(2);
  return created;
}

export function visitorType(...zoneIds: number[]): VisitorType {
  const created = VisitorType.create("GUEST", "Guest", zoneIds);
  created.assignId(3);
  return created;
}

export function parties(overrides: Partial<VisitParties> = {}): VisitParties {
  return { site: site(), host: host(), type: visitorType(Lobby), ...overrides };
}

export function details(overrides: Partial<VisitDetails> = {}): VisitDetails {
  const visitor = { visitorName: "Visitor 001", email: "visitor1@example.com", company: null };
  return { ...visitor, expectedFrom: at("10:00"), expectedUntil: at("12:00"), ...overrides };
}

let lastVisit = 0;

/** Somebody who is expected from 10:00 until 12:00. */
export function visit(overrides: Partial<VisitDetails> = {}): Visit {
  const registered = Visit.register(parties(), details(overrides), Now);
  lastVisit += 1;
  registered.assignId(lastVisit);
  return registered;
}

/** Runs <act> and returns the code of the rule it broke. */
export function brokenRule(act: () => unknown): string {
  try {
    act();
  } catch (error) {
    expect(error).toBeInstanceOf(BusinessRuleError);
    return (error as BusinessRuleError).code;
  }
  throw new Error("No rule was broken.");
}
