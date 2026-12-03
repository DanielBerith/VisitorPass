import { AggregateRoot, type DomainEvent } from "../common/entity.js";
import type { Site } from "../sites/site.js";
import type { Refusal, RefusalReason } from "./check-in.js";
import type { Visit } from "./visit.js";

export interface DenialState {
  id: number;
  version: number;
  visitId: number;
  siteId: number;
  reason: RefusalReason;
  deniedAt: Date;
  deniedBy: string;
}

export interface CheckInDenied extends DomainEvent {
  readonly type: "CheckInDenied";
  readonly visitId: number;
  readonly siteCode: string;
  readonly reason: RefusalReason;
}

/** A check-in that was refused. */
export class Denial extends AggregateRoot {
  readonly state: Readonly<DenialState>;

  private constructor(state: DenialState) {
    super(state.id, state.version);
    this.state = state;
  }

  static of(visit: Visit, site: Site, { reason }: Refusal, actor: string, now: Date): Denial {
    const visitId = visit.id;
    const denial = new Denial({ id: 0, version: 0, visitId, siteId: site.id, reason, deniedAt: now, deniedBy: actor });
    denial.raise((): CheckInDenied => ({ type: "CheckInDenied", occurredAt: now, visitId, siteCode: site.code, reason }));
    return denial;
  }

  static restore(state: DenialState): Denial {
    return new Denial(state);
  }
}
