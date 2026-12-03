import { z } from "zod";
import { dateOf } from "../../domain/common/dates.js";
import { DenyEntry, type DenyEntryState } from "../../domain/people/deny-entry.js";
import { Host } from "../../domain/people/host.js";
import { mapPage, type Paged } from "../common/paging.js";
import { email, object, optionalDate, optionalId, pagingShape, parse, query, text } from "../common/validation.js";
import { found, type AppUnitOfWork } from "../repositories.js";
import { siteWith } from "../sites/site-service.js";

const addRequest = object({
  email: email(Host.TextMaxLength),
  reason: text(DenyEntry.ReasonMaxLength),
  siteId: optionalId(),
  until: optionalDate(),
});

const denyQuery = z.object({ search: query.text(), siteId: query.id(), isActive: query.boolean(), ...pagingShape });

export type DenyEntryDto = Omit<DenyEntryState, "version">;

export class DenyListService {
  readonly #uow: AppUnitOfWork;

  constructor(uow: AppUnitOfWork) {
    this.#uow = uow;
  }

  /** Everything that was ever on the list, or with isActive only what counts today. */
  list(input: unknown): Paged<DenyEntryDto> {
    const { isActive, ...filter } = parse(denyQuery, input);
    return this.#uow.read((tx) => {
      const activeOn = isActive ? dateOf(tx.now) : undefined;
      return mapPage(tx.denyList.list({ ...filter, activeOn }), entryDto);
    });
  }

  add(actor: string, input: unknown): Promise<DenyEntryDto> {
    const request = parse(addRequest, input);
    return this.#uow.write(actor, (tx) => {
      if (request.siteId !== null) {
        siteWith(tx, request.siteId);
      }
      const entry = tx.denyList.add(DenyEntry.add(request, tx.actor, tx.now));
      tx.save();
      return entryDto(entry);
    });
  }

  lift(actor: string, id: number): Promise<DenyEntryDto> {
    return this.#uow.write(actor, (tx) => {
      const entry = found(tx.denyList.get(id), "Deny list entry", id);
      entry.lift(tx.now);
      return entryDto(entry);
    });
  }
}

function entryDto(entry: DenyEntry): DenyEntryDto {
  const { version: _version, ...state } = entry.state;
  return { ...state, id: entry.id };
}
