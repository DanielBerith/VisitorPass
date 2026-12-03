import { z } from "zod";
import { VisitorType, type VisitorTypeState } from "../../domain/people/visitor-type.js";
import { ConflictError } from "../common/errors.js";
import { mapPage, type Paged } from "../common/paging.js";
import { code, idList, object, pagingShape, parse, query, text } from "../common/validation.js";
import { found, type AppUnitOfWork, type Tx } from "../repositories.js";

const MaxZones = 500;

const details = { name: text(VisitorType.NameMaxLength), zoneIds: idList(MaxZones) };

const createRequest = object({ code: code(VisitorType.CodeMaxLength), ...details });

const changeRequest = object(details);

const typeQuery = z.object({ search: query.text(), isActive: query.boolean(), ...pagingShape });

export interface VisitorTypeDto extends Omit<VisitorTypeState, "version"> {
  zoneIds: number[];
}

export class VisitorTypeService {
  readonly #uow: AppUnitOfWork;

  constructor(uow: AppUnitOfWork) {
    this.#uow = uow;
  }

  list(input: unknown): Paged<VisitorTypeDto> {
    const filter = parse(typeQuery, input);
    return this.#uow.read((tx) => mapPage(tx.visitorTypes.list(filter), typeDto));
  }

  get(id: number): VisitorTypeDto {
    return this.#uow.read((tx) => typeDto(typeWith(tx, id)));
  }

  create(actor: string, input: unknown): Promise<VisitorTypeDto> {
    const request = parse(createRequest, input);
    return this.#uow.write(actor, (tx) => {
      ensureZonesExist(tx, request.zoneIds);
      const type = VisitorType.create(request.code, request.name, request.zoneIds);
      if (tx.visitorTypes.codeTaken(type.code)) {
        throw new ConflictError(`Visitor type code ${type.code} is already in use.`);
      }
      tx.visitorTypes.add(type);
      tx.save();
      return typeDto(type);
    });
  }

  /** Badges that were already given out keep their zones. */
  change(actor: string, id: number, input: unknown): Promise<VisitorTypeDto> {
    const { name, zoneIds } = parse(changeRequest, input);
    return this.#change(actor, id, (type, tx) => {
      ensureZonesExist(tx, zoneIds);
      type.change(name, zoneIds);
    });
  }

  setActive(actor: string, id: number, isActive: boolean): Promise<VisitorTypeDto> {
    return this.#change(actor, id, (type) => type.setActive(isActive));
  }

  #change(actor: string, id: number, change: (type: VisitorType, tx: Tx) => void): Promise<VisitorTypeDto> {
    return this.#uow.write(actor, (tx) => {
      const type = typeWith(tx, id);
      change(type, tx);
      return typeDto(type);
    });
  }
}

export function typeWith(tx: Tx, id: number): VisitorType {
  return found(tx.visitorTypes.get(id), "Visitor type", id);
}

function ensureZonesExist(tx: Tx, zoneIds: readonly number[]): void {
  const known = tx.sites.knownZones(zoneIds);
  for (const id of zoneIds) {
    found(known.includes(id) ? id : undefined, "Zone", id);
  }
}

function typeDto(type: VisitorType): VisitorTypeDto {
  const { version: _version, ...state } = type.state;
  return { ...state, id: type.id, zoneIds: type.access.map((access) => access.state.zoneId) };
}
