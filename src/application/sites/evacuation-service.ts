import { z } from "zod";
import { Evacuation, type EvacuationState, type EvacueeState } from "../../domain/sites/evacuation.js";
import { ConflictError } from "../common/errors.js";
import { mapPage, type Paged } from "../common/paging.js";
import { pagingShape, parse, query } from "../common/validation.js";
import { found, type AppUnitOfWork, type Tx } from "../repositories.js";
import { personOnSite, type PersonOnSiteDto } from "../visits/visit-report-service.js";
import { visitWith } from "../visits/visit-service.js";
import { siteWith } from "./site-service.js";

const evacuationQuery = z.object({ siteId: query.id(), isRunning: query.boolean(), ...pagingShape });

export interface EvacuationDto extends Omit<EvacuationState, "version"> {
  siteCode: string;
  missing: number;
  /** Who is missing comes first. */
  people: (PersonOnSiteDto & EvacueeState)[];
}

export class EvacuationService {
  readonly #uow: AppUnitOfWork;

  constructor(uow: AppUnitOfWork) {
    this.#uow = uow;
  }

  list(input: unknown): Paged<EvacuationDto> {
    const filter = parse(evacuationQuery, input);
    return this.#uow.read((tx) => mapPage(tx.evacuations.list(filter), (evacuation) => evacuationDto(tx, evacuation)));
  }

  get(id: number): EvacuationDto {
    return this.#uow.read((tx) => evacuationDto(tx, evacuationWith(tx, id)));
  }

  /** Starts a roll call. Nobody can check in until it ends. */
  start(actor: string, siteId: number): Promise<EvacuationDto> {
    return this.#uow.write(actor, (tx) => {
      const site = siteWith(tx, siteId);
      const running = tx.evacuations.runningAt(siteId);
      if (running) {
        throw new ConflictError(`Evacuation ${running.id} is still running at ${site.code}.`);
      }
      const evacuation = tx.evacuations.add(Evacuation.start(site, tx.visits.onSite(siteId), tx.actor, tx.now));
      tx.save();
      return evacuationDto(tx, evacuation);
    });
  }

  markSafe(actor: string, id: number, visitId: number): Promise<EvacuationDto> {
    return this.#change(actor, id, (evacuation, tx) => evacuation.markSafe(visitId, tx.actor, tx.now));
  }

  end(actor: string, id: number): Promise<EvacuationDto> {
    return this.#change(actor, id, (evacuation, tx) => evacuation.end(tx.now));
  }

  #change(actor: string, id: number, change: (evacuation: Evacuation, tx: Tx) => void): Promise<EvacuationDto> {
    return this.#uow.write(actor, (tx) => {
      const evacuation = evacuationWith(tx, id);
      change(evacuation, tx);
      return evacuationDto(tx, evacuation);
    });
  }
}

function evacuationWith(tx: Tx, id: number): Evacuation {
  return found(tx.evacuations.get(id), "Evacuation", id);
}

function evacuationDto(tx: Tx, evacuation: Evacuation): EvacuationDto {
  const { version: _version, ...state } = evacuation.state;
  const { missing } = evacuation;
  const safe = evacuation.people.filter((person) => !missing.includes(person));
  return {
    ...state,
    id: evacuation.id,
    siteCode: siteWith(tx, state.siteId).code,
    missing: missing.length,
    people: [...missing, ...safe].map((person) => ({ ...personOnSite(tx, visitWith(tx, person.state.visitId)), ...person.state })),
  };
}
