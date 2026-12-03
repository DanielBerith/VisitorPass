import { AggregateRoot, Entity } from "../common/entity.js";
import { BusinessRuleError } from "../common/errors.js";
import type { Visit } from "../visits/visit.js";
import type { Site } from "./site.js";

export interface EvacuationState {
  id: number;
  version: number;
  siteId: number;
  startedAt: Date;
  startedBy: string;
  endedAt: Date | null;
}

export interface EvacueeState {
  visitId: number;
  safeAt: Date | null;
  safeBy: string | null;
}

export class Evacuee extends Entity {
  readonly state: Readonly<EvacueeState>;

  constructor(id: number, state: EvacueeState) {
    super(id);
    this.state = state;
  }
}

/** The roll call of everybody who was on site when an evacuation started. */
export class Evacuation extends AggregateRoot {
  readonly state: Readonly<EvacuationState>;
  readonly #state: EvacuationState;
  readonly #people: Evacuee[];

  private constructor(state: EvacuationState, people: readonly Evacuee[]) {
    super(state.id, state.version);
    this.#state = { ...state };
    this.state = this.#state;
    this.#people = [...people];
  }

  static start(site: Site, onSite: readonly Visit[], actor: string, now: Date): Evacuation {
    return new Evacuation(
      { id: 0, version: 0, siteId: site.id, startedAt: now, startedBy: actor, endedAt: null },
      onSite.map((visit) => new Evacuee(0, { visitId: visit.id, safeAt: null, safeBy: null })),
    );
  }

  static restore(state: EvacuationState, people: readonly Evacuee[]): Evacuation {
    return new Evacuation(state, people);
  }

  get people(): readonly Evacuee[] {
    return this.#people;
  }

  get missing(): readonly Evacuee[] {
    return this.#people.filter((person) => person.state.safeAt === null);
  }

  markSafe(visitId: number, actor: string, now: Date): void {
    this.#ensureRunning();
    const index = this.#people.findIndex((person) => person.state.visitId === visitId);
    const person = this.#people[index];
    if (!person) {
      throw new BusinessRuleError("not_on_list", `Visit ${visitId} isn't on the list of this evacuation.`);
    }
    if (person.state.safeAt === null) {
      this.#people[index] = new Evacuee(person.id, { visitId, safeAt: now, safeBy: actor });
    }
  }

  /** It can end with people missing, as those can't always be found. */
  end(now: Date): void {
    this.#ensureRunning();
    this.#state.endedAt = now;
  }

  #ensureRunning(): void {
    const { endedAt } = this.#state;
    if (endedAt !== null) {
      throw new BusinessRuleError("evacuation_over", `The evacuation ended at ${endedAt.toISOString()}.`);
    }
  }
}
