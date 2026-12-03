import { describe, expect, it } from "vitest";
import { IntervalJob } from "../../../src/infrastructure/jobs/interval-job.js";
import { ManualClock } from "../../../src/infrastructure/time/clocks.js";

describe("an interval job", () => {
  function start(work: () => Promise<string | null>) {
    const clock = new ManualClock(new Date("2026-03-16T09:00:00Z"));
    const log: string[] = [];
    const logger = { info: (message: string) => void log.push(message), error: (message: string) => void log.push(message) };
    const job = new IntervalJob({ name: "Check", clock, seconds: 30, work, logger });
    job.start();
    return { clock, log, job };
  }

  it("runs at once and then after every pause", async () => {
    let runs = 0;
    const { clock } = start(async () => `run ${++runs}`);
    await clock.advance(0);
    expect(runs).toBe(1);
    await clock.advance(29_999);
    expect(runs).toBe(1);
    await clock.advance(60_001);
    expect(runs).toBe(4);
  });

  it("logs only when there is something to tell", async () => {
    const results = ["overstays: 2", null, "overstays: 1"];
    const { clock, log } = start(async () => results.shift() ?? null);
    await clock.advance(120_000);
    expect(log).toEqual(["Check: overstays: 2", "Check: overstays: 1"]);
  });

  it("tries again after a failure", async () => {
    let runs = 0;
    const { clock, log } = start(async () => {
      runs += 1;
      throw new Error("The database is busy.");
    });
    await clock.advance(30_000);
    expect(runs).toBe(2);
    expect(log[0]).toBe("Check failed; it will try again at its next run.");
  });

  it("stops when asked to, also during a run", async () => {
    let runs = 0;
    const { clock, job } = start(async () => {
      runs += 1;
      job.stop();
      return null;
    });
    await clock.advance(120_000);
    expect(runs).toBe(1);
  });
});
