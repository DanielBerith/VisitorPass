import { addHours } from "../common/dates.js";
import { AggregateRoot, type DomainEvent } from "../common/entity.js";
import { BusinessRuleError } from "../common/errors.js";
import { Guard } from "../common/guard.js";
import { StatusTransitions } from "../common/status-transitions.js";
import { checkedEmail, type Host } from "../people/host.js";
import type { VisitorType } from "../people/visitor-type.js";
import type { Site } from "../sites/site.js";

export const VisitStatuses = ["Expected", "OnSite", "Left", "Missed", "Cancelled"] as const;
export type VisitStatus = (typeof VisitStatuses)[number];

export interface VisitDetails {
  visitorName: string;
  email: string;
  company: string | null;
  expectedFrom: Date;
  expectedUntil: Date;
}

/** Who and where somebody visits, and as what. */
export interface VisitParties {
  site: Site;
  host: Host;
  type: VisitorType;
}

export interface VisitState extends VisitDetails {
  id: number;
  version: number;
  siteId: number;
  hostId: number;
  visitorTypeId: number;
  status: VisitStatus;
  badgeCode: string | null;
  /** The zones the badge is for. */
  zones: string[];
  checkedInAt: Date | null;
  checkedOutAt: Date | null;
  isOverstay: boolean;
}

export interface VisitorCheckedIn extends DomainEvent {
  readonly type: "VisitorCheckedIn";
  readonly visitId: number;
  readonly siteCode: string;
  readonly badgeCode: string;
}

export interface SiteAtCapacity extends DomainEvent {
  readonly type: "SiteAtCapacity";
  readonly siteCode: string;
  readonly maxOccupancy: number;
}

export interface VisitorOverstayed extends DomainEvent {
  readonly type: "VisitorOverstayed";
  readonly visitId: number;
  readonly siteId: number;
  readonly expectedUntil: Date;
}

export class Visit extends AggregateRoot {
  static readonly TextMaxLength = 100;
  static readonly MaxHours = 24;
  static readonly Transitions = new StatusTransitions<VisitStatus>("Visit")
    .allow("Expected", "OnSite", "Missed", "Cancelled")
    .allow("OnSite", "Left");

  readonly state: Readonly<VisitState>;
  readonly #state: VisitState;

  private constructor(state: VisitState) {
    super(state.id, state.version);
    this.#state = { ...state };
    this.state = this.#state;
  }

  static register(parties: VisitParties, details: VisitDetails, now: Date): Visit {
    return new Visit({
      id: 0,
      version: 0,
      ...checkedParties(parties),
      ...checkedDetails(details, now),
      status: "Expected",
      badgeCode: null,
      zones: [],
      checkedInAt: null,
      checkedOutAt: null,
      isOverstay: false,
    });
  }

  static restore(state: VisitState): Visit {
    return new Visit(state);
  }

  change(parties: VisitParties, details: VisitDetails, now: Date): void {
    if (this.#state.status !== "Expected") {
      throw new BusinessRuleError("not_expected", `A visit that is ${this.#state.status} can't be changed.`);
    }
    Object.assign(this.#state, checkedParties(parties), checkedDetails(details, now));
  }

  cancel(): void {
    this.#moveTo("Cancelled");
  }

  /** <others> is how many visitors are already on site. */
  checkIn({ site, type }: Omit<VisitParties, "host">, badgeCode: string, others: number, now: Date): void {
    this.#moveTo("OnSite");
    Object.assign(this.#state, { badgeCode, zones: type.zonesAt(site), checkedInAt: now });
    const siteCode = site.code;
    this.raise((): VisitorCheckedIn => ({ type: "VisitorCheckedIn", occurredAt: now, visitId: this.id, siteCode, badgeCode }));
    const { maxOccupancy } = site.state;
    if (others + 1 === maxOccupancy) {
      this.raise((): SiteAtCapacity => ({ type: "SiteAtCapacity", occurredAt: now, siteCode, maxOccupancy }));
    }
  }

  checkOut(now: Date): void {
    this.#moveTo("Left");
    this.#state.checkedOutAt = now;
    this.#state.isOverstay ||= now > this.#state.expectedUntil;
  }

  /** Lets somebody who is on site stay longer. */
  extend(until: Date, now: Date): void {
    const { status, expectedFrom } = this.#state;
    if (status !== "OnSite") {
      throw new BusinessRuleError("not_on_site", `A visit that is ${status} can't be extended.`);
    }
    checkWindow(expectedFrom, until, now);
    this.#state.expectedUntil = until;
    this.#state.isOverstay = false;
  }

  /** Deals with a visit whose window is over: somebody on site overstays, and somebody expected didn't come. */
  expire(now: Date): void {
    const { status, expectedUntil, siteId } = this.#state;
    if (status === "Expected") {
      this.#moveTo("Missed");
    } else if (!this.#state.isOverstay) {
      this.#state.isOverstay = true;
      this.raise((): VisitorOverstayed => ({ type: "VisitorOverstayed", occurredAt: now, visitId: this.id, siteId, expectedUntil }));
    }
  }

  #moveTo(status: VisitStatus): void {
    Visit.Transitions.ensureCanTransition(this.#state.status, status);
    this.#state.status = status;
  }
}

function checkedParties({ site, host, type }: VisitParties): Pick<VisitState, "siteId" | "hostId" | "visitorTypeId"> {
  site.ensureActive();
  host.ensureActive();
  type.ensureActive();
  if (type.zonesAt(site).length === 0) {
    throw new BusinessRuleError("no_access", `Visitor type ${type.code} can't enter any zone of ${site.code}.`);
  }
  return { siteId: site.id, hostId: host.id, visitorTypeId: type.id };
}

function checkedDetails({ visitorName, email, company, expectedFrom, expectedUntil }: VisitDetails, now: Date): VisitDetails {
  checkWindow(expectedFrom, expectedUntil, now);
  return {
    visitorName: Guard.text(visitorName, "Visitor name", Visit.TextMaxLength),
    email: checkedEmail(email),
    company: Guard.optionalText(company, "Company", Visit.TextMaxLength),
    expectedFrom,
    expectedUntil,
  };
}

function checkWindow(from: Date, until: Date, now: Date): void {
  if (until <= from || until > addHours(from, Visit.MaxHours)) {
    throw new BusinessRuleError("invalid_window", `A visit ends after it starts, and within ${Visit.MaxHours} hours.`);
  }
  if (until <= now) {
    throw new BusinessRuleError("window_over", "The visit would be over already.");
  }
}
