import { dateOf, type DateOnly } from "../common/dates.js";
import { AggregateRoot } from "../common/entity.js";
import { BusinessRuleError } from "../common/errors.js";
import { Guard } from "../common/guard.js";
import { checkedEmail } from "./host.js";

export interface DenyDetails {
  email: string;
  reason: string;
  /** Null for every site. */
  siteId: number | null;
  /** The last day it counts, or null when it has no end. */
  until: DateOnly | null;
}

export interface DenyEntryState extends DenyDetails {
  id: number;
  version: number;
  addedOn: DateOnly;
  addedBy: string;
  liftedOn: DateOnly | null;
}

/** Somebody who isn't let in. */
export class DenyEntry extends AggregateRoot {
  static readonly ReasonMaxLength = 300;

  readonly state: Readonly<DenyEntryState>;
  readonly #state: DenyEntryState;

  private constructor(state: DenyEntryState) {
    super(state.id, state.version);
    this.#state = { ...state };
    this.state = this.#state;
  }

  static add({ email, reason, siteId, until }: DenyDetails, actor: string, now: Date): DenyEntry {
    const today = dateOf(now);
    if (until !== null && until < today) {
      throw new BusinessRuleError("date_in_past", `${until} is in the past.`);
    }
    return new DenyEntry({
      id: 0,
      version: 0,
      email: checkedEmail(email),
      reason: Guard.text(reason, "Reason", DenyEntry.ReasonMaxLength),
      siteId,
      until,
      addedOn: today,
      addedBy: actor,
      liftedOn: null,
    });
  }

  static restore(state: DenyEntryState): DenyEntry {
    return new DenyEntry(state);
  }

  lift(now: Date): void {
    if (this.#state.liftedOn !== null) {
      throw new BusinessRuleError("already_lifted", `This was lifted on ${this.#state.liftedOn}.`);
    }
    this.#state.liftedOn = dateOf(now);
  }

  countsAt(siteId: number, date: DateOnly): boolean {
    const { liftedOn, until } = this.#state;
    return liftedOn === null && (until === null || date <= until) && (this.#state.siteId ?? siteId) === siteId;
  }
}
