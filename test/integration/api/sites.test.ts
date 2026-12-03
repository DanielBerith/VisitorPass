import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { created, ok, problem } from "../support/client.js";
import { Guest, Host1, Hq, Lab, Lobby, startApp, type TestApp } from "../support/harness.js";

describe("sites and people", () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await startApp();
  });

  afterEach(async () => {
    await t.close();
  });

  it("have sites with zones and an occupancy", async () => {
    const response = await t.client.post("/api/sites", { code: "plant", name: "Sample Site 2", maxOccupancy: 5 });
    const site = created(response);
    expect(site).toEqual({ id: 2, code: "PLANT", name: "Sample Site 2", maxOccupancy: 5, isActive: true, onSite: 0, zones: [] });
    expect(response.location).toBe("/api/sites/2");
    const withZone = ok(await t.client.post("/api/sites/2/zones", { name: "Gate" }));
    const [{ id }] = withZone.zones;
    expect(ok(await t.client.put(`/api/sites/2/zones/${id}`, { name: "North gate" })).zones).toEqual([{ id, name: "North gate" }]);
    expect(ok(await t.client.delete(`/api/sites/2/zones/${id}`)).zones).toEqual([]);
    expect(problem(await t.client.delete(`/api/sites/${Hq}/zones/${Lobby}`), 422).detail).toBe("The zone is open to GUEST.");
    problem(await t.client.post("/api/sites", { code: "PLANT", name: "Again", maxOccupancy: 5 }), 409);
    expect(ok(await t.client.put("/api/sites/2", { name: "Plant", maxOccupancy: 8 }))).toMatchObject({ name: "Plant", maxOccupancy: 8 });
    const codes = async (query: string) => (await t.client.getOk(`/api/sites?${query}`)).items.map((one: any) => one.code);
    expect(await codes("search=plan")).toEqual(["PLANT"]);
    ok(await t.client.post("/api/sites/2/deactivate"));
    expect(await codes("isActive=true")).toEqual(["HQ"]);
    expect(ok(await t.client.post("/api/sites/2/activate")).isActive).toBe(true);
  });

  it("can't be deactivated while somebody is expected", async () => {
    const { id } = await t.api.register();
    expect(problem(await t.client.post(`/api/sites/${Hq}/deactivate`), 422).code).toBe("site_in_use");
    expect(problem(await t.client.post(`/api/hosts/${Host1}/deactivate`), 422).code).toBe("host_in_use");
    ok(await t.api.step(id, "cancel"));
    ok(await t.client.post(`/api/sites/${Hq}/deactivate`));
    expect(ok(await t.client.post(`/api/hosts/${Host1}/deactivate`)).isActive).toBe(false);
    expect(ok(await t.client.post(`/api/hosts/${Host1}/activate`)).isActive).toBe(true);
  });

  it("have hosts with their own email", async () => {
    const host = created(await t.client.post("/api/hosts", { name: "Employee 002", email: "Host2@example.com" }));
    expect(host).toEqual({ id: 2, name: "Employee 002", email: "host2@example.com", department: null, isActive: true });
    const change = (email: string) => t.client.put("/api/hosts/2", { name: "Employee 02", email, department: "Finance" });
    expect(ok(await change("host2@example.com"))).toMatchObject({ name: "Employee 02", department: "Finance" });
    expect(problem(await change("HOST1@example.com"), 409).detail).toBe("There already is a host with the email host1@example.com.");
    problem(await t.client.post("/api/hosts", { name: "Employee 003", email: "host2@example.com" }), 409);
    const names = async (query: string) => (await t.client.getOk(`/api/hosts?${query}`)).items.map((one: any) => one.name);
    expect(await names("search=finance")).toEqual(["Employee 02"]);
    expect(await names("isActive=true")).toEqual(["Employee 001", "Employee 02"]);
  });

  it("have visitor types with the zones they may enter", async () => {
    const type = created(await t.client.post("/api/visitor-types", { code: "contractor", name: "Contractor", zoneIds: [Lab, Lobby] }));
    expect(type).toEqual({ id: 2, code: "CONTRACTOR", name: "Contractor", isActive: true, zoneIds: [Lab, Lobby] });
    expect(ok(await t.client.put("/api/visitor-types/2", { name: "Contractors", zoneIds: [Lab] })).zoneIds).toEqual([Lab]);
    expect(problem(await t.client.put("/api/visitor-types/2", { name: "Contractors", zoneIds: [99] }), 404).detail).toBe(
      "Zone 99 was not found.",
    );
    problem(await t.client.post("/api/visitor-types", { code: "GUEST", name: "Guest", zoneIds: [] }), 409);
    ok(await t.client.post(`/api/visitor-types/${Guest}/deactivate`));
    expect(problem(await t.client.post("/api/visits", t.api.visitRequest()), 422).code).toBe("visitor_type_inactive");
    ok(await t.client.post(`/api/visitor-types/${Guest}/activate`));
    ok(await t.client.put(`/api/visitor-types/${Guest}`, { name: "Guest", zoneIds: [] }));
    expect(problem(await t.client.post("/api/visits", t.api.visitRequest()), 422).code).toBe("no_access");
    expect((await t.client.getOk("/api/visitor-types?search=contr&isActive=true")).totalCount).toBe(1);
    expect((await t.client.getOk("/api/visitor-types/1")).code).toBe("GUEST");
  });

  it("have a deny list", async () => {
    const add = (body: object) => t.client.post("/api/deny-list", { email: "visitor1@example.com", reason: "Theft", ...body });
    expect(created(await add({ siteId: Hq, until: "2026-03-20" }))).toEqual({
      id: 1,
      email: "visitor1@example.com",
      reason: "Theft",
      siteId: Hq,
      until: "2026-03-20",
      addedOn: "2026-03-16",
      addedBy: "user1",
      liftedOn: null,
    });
    created(await add({ email: "visitor2@example.com" }));
    problem(await add({ siteId: 99 }), 404);
    problem(await add({ until: "2026-03-15" }), 422);
    const ids = async (query: string) => (await t.client.getOk(`/api/deny-list?${query}`)).items.map((entry: any) => entry.id);
    expect(await ids("isActive=true")).toEqual([2, 1]);
    expect(await ids("siteId=2")).toEqual([2]);
    expect(await ids("search=visitor1")).toEqual([1]);
    t.clock.set(new Date("2026-03-21T09:00:00Z"));
    expect(await ids("isActive=true")).toEqual([2]);
    ok(await t.client.post("/api/deny-list/2/lift"));
    expect(await ids("isActive=true")).toEqual([]);
    expect(problem(await t.client.post("/api/deny-list/2/lift"), 422).code).toBe("already_lifted");
  });
});
