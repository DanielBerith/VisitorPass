import { buildApp, type App } from "../../../src/api/app.js";
import { applyMigrations, openDatabase } from "../../../src/infrastructure/persistence/database.js";
import { seedSampleData } from "../../../src/infrastructure/seeding/sample-data.js";
import { ManualClock } from "../../../src/infrastructure/time/clocks.js";
import { created, EventRecorder, ok, TestClient, type ApiResponse } from "./client.js";

export const StartTime = new Date("2026-03-16T09:00:00Z");
export const EventTypes = ["VisitorCheckedIn", "VisitorOverstayed", "CheckInDenied", "SiteAtCapacity"] as const;

/** Ids of the test data: a site for two visitors with a lobby and a lab, a host, and guests who may enter the lobby. */
export const [Hq, Lobby, Lab, Host1, Guest] = [1, 1, 2, 1, 1];

export interface TestApp {
  app: App;
  clock: ManualClock;
  client: TestClient;
  api: VisitApi;
  events: EventRecorder;
  /** Moves the clock to a time on the first day. */
  goTo(time: string): void;
  close(): Promise<void>;
}

export function at(time: string, date = "2026-03-16"): string {
  return `${date}T${time}:00.000Z`;
}

/** The API on an in-memory database of its own, with a clock that moves only when told to. */
export async function startApp(options: { seed?: boolean; now?: string } = {}): Promise<TestApp> {
  const database = openDatabase(":memory:");
  applyMigrations(database);
  const clock = new ManualClock(options.now ? new Date(options.now) : StartTime);
  const app = buildApp({ database, clock });
  if (options.seed) {
    await seedSampleData(app.servicesAt, clock);
  } else {
    const { sites, hosts, visitorTypes } = app.services;
    await sites.create("setup", { code: "HQ", name: "Sample Site 1", maxOccupancy: 2, zones: ["Lobby", "Lab"] });
    await hosts.create("setup", { name: "Employee 001", email: "host1@example.com", department: "Sales" });
    await visitorTypes.create("setup", { code: "GUEST", name: "Guest", zoneIds: [Lobby] });
  }
  const events = new EventRecorder();
  for (const type of EventTypes) {
    app.events.register(type, events.handle);
  }
  await app.server.ready();
  const client = new TestClient(app.server);
  const goTo = (time: string) => clock.set(new Date(at(time)));
  return { app, clock, client, api: new VisitApi(client), events, goTo, close: () => app.server.close() };
}

/** Shortcuts for visits over HTTP. */
export class VisitApi {
  readonly client: TestClient;

  constructor(client: TestClient) {
    this.client = client;
  }

  as(actor: string): VisitApi {
    return new VisitApi(this.client.as(actor));
  }

  /** Visitor <number>, who is expected from 10:00 until 12:00. */
  visitRequest(number = 1, overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
      visitorName: `Visitor 00${number}`,
      email: `visitor${number}@example.com`,
      siteId: Hq,
      hostId: Host1,
      visitorTypeId: Guest,
      expectedFrom: at("10:00"),
      expectedUntil: at("12:00"),
      ...overrides,
    };
  }

  async register(number = 1, overrides: Record<string, unknown> = {}): Promise<any> {
    return created(await this.client.post("/api/visits", this.visitRequest(number, overrides)));
  }

  step(visitId: number, step: "check-in" | "check-out" | "cancel" | "extend", body?: object): Promise<ApiResponse> {
    return this.client.post(`/api/visits/${visitId}/${step}`, body);
  }

  /** Registers a visitor and lets them in. The clock has to be in the window. */
  async arrive(number = 1, overrides: Record<string, unknown> = {}): Promise<any> {
    const { id } = await this.register(number, overrides);
    return ok(await this.step(id, "check-in"));
  }

  async checkOverstays(): Promise<any> {
    return ok(await this.client.post("/api/overstay-checks"));
  }
}
