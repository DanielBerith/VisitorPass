import { describe, expect, it } from "vitest";
import { Evacuation } from "../../../src/domain/sites/evacuation.js";
import { at, brokenRule, Lab, Lobby, Now, site, visit } from "../support/test-data.js";

describe("a site", () => {
  it("has zones with different names", () => {
    const hq = site();
    hq.addZone("Roof");
    expect(() => hq.addZone(" lobby ")).toThrow("Site HQ already has a zone named lobby.");
    hq.renameZone(Lobby, "LOBBY");
    expect(hq.zones.map((zone) => zone.state.name)).toEqual(["LOBBY", "Lab", "Roof"]);
    expect(brokenRule(() => hq.renameZone(Lab, "Lobby"))).toBe("duplicate_zone");
    expect(brokenRule(() => hq.renameZone(99, "Attic"))).toBe("unknown_zone");
  });

  it("keeps a zone that visitors may enter", () => {
    const hq = site();
    expect(() => hq.removeZone(Lab, ["GUEST", "CONTRACTOR"])).toThrow("The zone is open to GUEST, CONTRACTOR.");
    hq.removeZone(Lab, []);
    expect(hq.zones).toHaveLength(1);
  });

  it("stays active as long as it has visitors", () => {
    const hq = site();
    expect(() => hq.setActive(false, 3)).toThrow("3 visitors are on site or expected at HQ.");
    hq.setActive(false, 0);
    expect(brokenRule(() => hq.ensureActive())).toBe("site_inactive");
    hq.setActive(true, 0);
    hq.ensureActive();
  });

  it("takes at least one visitor", () => {
    expect(brokenRule(() => site(0))).toBe("out_of_range");
    const hq = site();
    hq.change("Sample Site 2", 50);
    expect(hq.state).toMatchObject({ name: "Sample Site 2", maxOccupancy: 50 });
  });
});

describe("an evacuation", () => {
  it("lists who is still missing", () => {
    const people = [visit(), visit(), visit()];
    const evacuation = Evacuation.start(site(), people, "user1", Now);
    const ids = () => evacuation.missing.map((person) => person.state.visitId);
    const [first = 0, second = 0, third = 0] = people.map((person) => person.id);
    expect(ids()).toEqual([first, second, third]);
    evacuation.markSafe(second, "user2", at("09:05"));
    evacuation.markSafe(second, "user3", at("09:06"));
    expect(ids()).toEqual([first, third]);
    expect(evacuation.people[1]?.state).toEqual({ visitId: second, safeAt: at("09:05"), safeBy: "user2" });
    expect(brokenRule(() => evacuation.markSafe(99_999, "user2", Now))).toBe("not_on_list");
  });

  it("ends once", () => {
    const person = visit();
    const evacuation = Evacuation.start(site(), [person], "user1", Now);
    evacuation.end(at("09:30"));
    expect(evacuation.state.endedAt).toEqual(at("09:30"));
    expect(brokenRule(() => evacuation.end(at("09:40")))).toBe("evacuation_over");
    expect(brokenRule(() => evacuation.markSafe(person.id, "user1", at("09:40")))).toBe("evacuation_over");
  });
});
