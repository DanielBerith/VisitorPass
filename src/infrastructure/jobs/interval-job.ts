import type { Clock } from "../../application/common/ports.js";

export interface JobLogger {
  info(message: string): void;
  error(message: string, error: unknown): void;
}

export interface IntervalJobOptions {
  name: string;
  clock: Clock;
  /** The pause between two runs. */
  seconds: number;
  /** Does the work and describes the result for the log, or gives null when there was nothing to do. */
  work: () => Promise<string | null>;
  logger: JobLogger;
}

/** Runs when started and then again after every pause. A run never overlaps the one before it. */
export class IntervalJob {
  readonly #options: IntervalJobOptions;
  #cancel: (() => void) | null = null;

  constructor(options: IntervalJobOptions) {
    this.#options = options;
  }

  start(): void {
    this.#cancel ??= this.#options.clock.schedule(0, () => this.#run());
  }

  stop(): void {
    this.#cancel?.();
    this.#cancel = null;
  }

  async #run(): Promise<void> {
    const { name, clock, seconds, work, logger } = this.#options;
    try {
      const result = await work();
      if (result !== null) {
        logger.info(`${name}: ${result}`);
      }
    } catch (error) {
      logger.error(`${name} failed; it will try again at its next run.`, error);
    }
    if (this.#cancel) {
      this.#cancel = clock.schedule(seconds * 1_000, () => this.#run());
    }
  }
}
