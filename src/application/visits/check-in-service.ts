import { z } from "zod";
import { BusinessRuleError } from "../../domain/common/errors.js";
import { newBadgeCode } from "../../domain/visits/badge.js";
import { RefusalReasons, refusalOf, type Refusal } from "../../domain/visits/check-in.js";
import { Denial, type DenialState } from "../../domain/visits/denial.js";
import { Visit } from "../../domain/visits/visit.js";
import { mapPage, type Paged } from "../common/paging.js";
import { checkDateRange, moment, object, pagingShape, parse, query } from "../common/validation.js";
import { typeWith } from "../people/visitor-type-service.js";
import { found, type AppUnitOfWork, type Tx } from "../repositories.js";
import { siteWith } from "../sites/site-service.js";
import { visitDto, visitWith, type VisitDto } from "./visit-service.js";

const extendRequest = object({ until: moment() });

const denialQuery = z
  .object({
    siteId: query.id(),
    visitId: query.id(),
    reason: query.oneOf(RefusalReasons),
    from: query.date(),
    to: query.date(),
    ...pagingShape,
  })
  .superRefine((value, ctx) => checkDateRange(value.from, value.to, ctx, "to", "from"));

export interface DenialDto extends Omit<DenialState, "version"> {
  siteCode: string;
  visitorName: string;
}

export interface OverstayCheckDto {
  overstays: number[];
  missed: number[];
}

/** What happens at the door. */
export class CheckInService {
  readonly #uow: AppUnitOfWork;

  constructor(uow: AppUnitOfWork) {
    this.#uow = uow;
  }

  /** Lets a visitor in. A refusal is recorded and announced before the request fails. */
  async checkIn(actor: string, visitId: number): Promise<VisitDto> {
    const result = await this.#uow.write(actor, (tx): VisitDto | Refusal => {
      const visit = visitWith(tx, visitId);
      Visit.Transitions.ensureCanTransition(visit.state.status, "OnSite");
      const site = siteWith(tx, visit.state.siteId);
      const onSite = tx.visits.onSite(site.id);
      const isEvacuated = tx.evacuations.runningAt(site.id) !== undefined;
      const type = typeWith(tx, visit.state.visitorTypeId);
      const denied = tx.denyList.of(visit.state.email);
      const refusal = refusalOf(visit, { site, type, isEvacuated, onSite, denied }, tx.now);
      if (refusal) {
        tx.denials.add(Denial.of(visit, site, refusal, tx.actor, tx.now));
        return refusal;
      }
      visit.checkIn({ site, type }, freeBadgeCode(tx), onSite.length, tx.now);
      return visitDto(tx, visit);
    });
    if ("reason" in result) {
      throw new BusinessRuleError("check_in_denied", result.message, { extensions: { reason: result.reason } });
    }
    return result;
  }

  checkOut(actor: string, visitId: number): Promise<VisitDto> {
    return this.#change(
      actor,
      (tx) => visitWith(tx, visitId),
      (visit, tx) => visit.checkOut(tx.now),
    );
  }

  extend(actor: string, visitId: number, input: unknown): Promise<VisitDto> {
    const { until } = parse(extendRequest, input);
    return this.#change(
      actor,
      (tx) => visitWith(tx, visitId),
      (visit, tx) => visit.extend(until, tx.now),
    );
  }

  /** Who a badge belongs to, and where it is valid. */
  badge(code: string): VisitDto {
    return this.#uow.read((tx) => visitDto(tx, visitOfBadge(tx, code)));
  }

  checkOutBadge(actor: string, code: string): Promise<VisitDto> {
    return this.#change(
      actor,
      (tx) => visitOfBadge(tx, code),
      (visit, tx) => visit.checkOut(tx.now),
    );
  }

  denials(input: unknown): Paged<DenialDto> {
    const filter = parse(denialQuery, input);
    return this.#uow.read((tx) =>
      mapPage(tx.denials.list(filter), (denial) => {
        const { version: _version, ...state } = denial.state;
        const { visitorName } = visitWith(tx, state.visitId).state;
        return { ...state, id: denial.id, siteCode: siteWith(tx, state.siteId).code, visitorName };
      }),
    );
  }

  /** Flags visitors who should have left, and visits that nobody came for. Running it again finds nothing new. */
  flagOverstays(actor: string): Promise<OverstayCheckDto> {
    return this.#uow.write(actor, (tx) => {
      const visits = tx.visits.overdue(tx.now);
      visits.forEach((visit) => visit.expire(tx.now));
      const idsWith = (status: string) => visits.filter((visit) => visit.state.status === status).map((visit) => visit.id);
      return { overstays: idsWith("OnSite"), missed: idsWith("Missed") };
    });
  }

  #change(actor: string, find: (tx: Tx) => Visit, change: (visit: Visit, tx: Tx) => void): Promise<VisitDto> {
    return this.#uow.write(actor, (tx) => {
      const visit = find(tx);
      change(visit, tx);
      return visitDto(tx, visit);
    });
  }
}

function visitOfBadge(tx: Tx, code: string): Visit {
  return found(tx.visits.withBadge(code.toUpperCase()), "Badge", code);
}

function freeBadgeCode(tx: Tx): string {
  let code = newBadgeCode();
  while (tx.visits.withBadge(code)) {
    code = newBadgeCode();
  }
  return code;
}
