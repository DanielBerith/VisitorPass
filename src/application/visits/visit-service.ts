import { z } from "zod";
import { Visit, VisitStatuses, type VisitDetails, type VisitParties, type VisitState } from "../../domain/visits/visit.js";
import { mapPage, type Paged } from "../common/paging.js";
import { checkDateRange, email, id, list, moment, object, optionalText, pagingShape, parse, query, text } from "../common/validation.js";
import { hostWith } from "../people/host-service.js";
import { typeWith } from "../people/visitor-type-service.js";
import { found, type AppUnitOfWork, type Tx } from "../repositories.js";
import { siteWith } from "../sites/site-service.js";

const MaxVisitors = 100;

const visitor = {
  visitorName: text(Visit.TextMaxLength),
  email: email(Visit.TextMaxLength),
  company: optionalText(Visit.TextMaxLength),
};

const appointment = {
  siteId: id(),
  hostId: id(),
  visitorTypeId: id(),
  expectedFrom: moment(),
  expectedUntil: moment(),
};

const visitRequest = object({ ...visitor, ...appointment });

const groupRequest = object({
  ...appointment,
  visitors: list(object(visitor), { min: 1, max: MaxVisitors, minMessage: "Give at least one visitor.", noun: "visitors" }),
});

const visitQuery = z
  .object({
    search: query.text(),
    siteId: query.id(),
    hostId: query.id(),
    status: query.oneOf(VisitStatuses),
    isOverstay: query.boolean(),
    from: query.date(),
    to: query.date(),
    ...pagingShape,
  })
  .superRefine((value, ctx) => checkDateRange(value.from, value.to, ctx, "to", "from"));

export interface VisitDto extends Omit<VisitState, "version"> {
  siteCode: string;
  hostName: string;
  visitorTypeCode: string;
}

type Appointment = z.output<typeof visitRequest>;

/** Visits before somebody arrives, and the history after it. */
export class VisitService {
  readonly #uow: AppUnitOfWork;

  constructor(uow: AppUnitOfWork) {
    this.#uow = uow;
  }

  list(input: unknown): Paged<VisitDto> {
    const filter = parse(visitQuery, input);
    return this.#uow.read((tx) => mapPage(tx.visits.list(filter), (visit) => visitDto(tx, visit)));
  }

  ofSite(siteId: number, input: unknown): Paged<VisitDto> {
    const filter = parse(visitQuery, input);
    return this.#uow.read((tx) => mapPage(tx.visits.list({ ...filter, siteId: siteWith(tx, siteId).id }), (visit) => visitDto(tx, visit)));
  }

  ofHost(hostId: number, input: unknown): Paged<VisitDto> {
    const filter = parse(visitQuery, input);
    return this.#uow.read((tx) => mapPage(tx.visits.list({ ...filter, hostId: hostWith(tx, hostId).id }), (visit) => visitDto(tx, visit)));
  }

  get(visitId: number): VisitDto {
    return this.#uow.read((tx) => visitDto(tx, visitWith(tx, visitId)));
  }

  register(actor: string, input: unknown): Promise<VisitDto> {
    const request = parse(visitRequest, input);
    return this.#uow.write(actor, (tx) => {
      const visit = tx.visits.add(Visit.register(partiesOf(tx, request), detailsOf(request), tx.now));
      tx.save();
      return visitDto(tx, visit);
    });
  }

  /** Registers several visitors for the same appointment, or none of them when one can't be. */
  registerGroup(actor: string, input: unknown): Promise<VisitDto[]> {
    const { visitors, ...request } = parse(groupRequest, input);
    return this.#uow.write(actor, (tx) => {
      const parties = partiesOf(tx, request);
      const visits = visitors.map((one) => tx.visits.add(Visit.register(parties, detailsOf({ ...one, ...request }), tx.now)));
      tx.save();
      return visits.map((visit) => visitDto(tx, visit));
    });
  }

  change(actor: string, visitId: number, input: unknown): Promise<VisitDto> {
    const request = parse(visitRequest, input);
    return this.#change(actor, visitId, (visit, tx) => visit.change(partiesOf(tx, request), detailsOf(request), tx.now));
  }

  cancel(actor: string, visitId: number): Promise<VisitDto> {
    return this.#change(actor, visitId, (visit) => visit.cancel());
  }

  #change(actor: string, visitId: number, change: (visit: Visit, tx: Tx) => void): Promise<VisitDto> {
    return this.#uow.write(actor, (tx) => {
      const visit = visitWith(tx, visitId);
      change(visit, tx);
      return visitDto(tx, visit);
    });
  }
}

export function visitWith(tx: Tx, visitId: number): Visit {
  return found(tx.visits.get(visitId), "Visit", visitId);
}

function partiesOf(tx: Tx, request: Pick<Appointment, "siteId" | "hostId" | "visitorTypeId">): VisitParties {
  return {
    site: siteWith(tx, request.siteId),
    host: hostWith(tx, request.hostId),
    type: typeWith(tx, request.visitorTypeId),
  };
}

function detailsOf({ visitorName, email: address, company, expectedFrom, expectedUntil }: VisitDetails): VisitDetails {
  return { visitorName, email: address, company, expectedFrom, expectedUntil };
}

export function visitDto(tx: Tx, visit: Visit): VisitDto {
  const { version: _version, ...state } = visit.state;
  return {
    ...state,
    id: visit.id,
    siteCode: siteWith(tx, state.siteId).code,
    hostName: hostWith(tx, state.hostId).state.name,
    visitorTypeCode: typeWith(tx, state.visitorTypeId).code,
  };
}
