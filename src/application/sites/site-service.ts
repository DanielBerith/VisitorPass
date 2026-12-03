import { z } from "zod";
import { Site, type SiteState } from "../../domain/sites/site.js";
import { ConflictError } from "../common/errors.js";
import { mapPage, type Paged } from "../common/paging.js";
import { code, integer, list, object, pagingShape, parse, query, text } from "../common/validation.js";
import { found, type AppUnitOfWork, type Tx } from "../repositories.js";

const details = { name: text(Site.NameMaxLength), maxOccupancy: integer(1, Site.MaxOccupancy) };

const createRequest = object({
  code: code(Site.CodeMaxLength),
  ...details,
  zones: list(text(Site.NameMaxLength), { max: Site.MaxZones, noun: "zones" }).default([]),
});

const changeRequest = object(details);

const zoneRequest = object({ name: text(Site.NameMaxLength) });

const siteQuery = z.object({ search: query.text(), isActive: query.boolean(), ...pagingShape });

export interface SiteDto extends Omit<SiteState, "version"> {
  /** How many visitors are there now. */
  onSite: number;
  zones: { id: number; name: string }[];
}

export class SiteService {
  readonly #uow: AppUnitOfWork;

  constructor(uow: AppUnitOfWork) {
    this.#uow = uow;
  }

  list(input: unknown): Paged<SiteDto> {
    const filter = parse(siteQuery, input);
    return this.#uow.read((tx) => mapPage(tx.sites.list(filter), (site) => siteDto(tx, site)));
  }

  get(id: number): SiteDto {
    return this.#uow.read((tx) => siteDto(tx, siteWith(tx, id)));
  }

  create(actor: string, input: unknown): Promise<SiteDto> {
    const request = parse(createRequest, input);
    return this.#uow.write(actor, (tx) => {
      const site = Site.create(request.code, request.name, request.maxOccupancy, request.zones);
      if (tx.sites.codeTaken(site.code)) {
        throw new ConflictError(`Site code ${site.code} is already in use.`);
      }
      tx.sites.add(site);
      tx.save();
      return siteDto(tx, site);
    });
  }

  change(actor: string, id: number, input: unknown): Promise<SiteDto> {
    const { name, maxOccupancy } = parse(changeRequest, input);
    return this.#change(actor, id, (site) => site.change(name, maxOccupancy));
  }

  setActive(actor: string, id: number, isActive: boolean): Promise<SiteDto> {
    return this.#change(actor, id, (site, tx) => site.setActive(isActive, tx.visits.countOpen({ siteId: id })));
  }

  addZone(actor: string, id: number, input: unknown): Promise<SiteDto> {
    const { name } = parse(zoneRequest, input);
    return this.#change(actor, id, (site) => site.addZone(name));
  }

  renameZone(actor: string, id: number, zoneId: number, input: unknown): Promise<SiteDto> {
    const { name } = parse(zoneRequest, input);
    return this.#change(actor, id, (site) => site.renameZone(zoneId, name));
  }

  removeZone(actor: string, id: number, zoneId: number): Promise<SiteDto> {
    return this.#change(actor, id, (site, tx) => {
      const types = tx.visitorTypes.withZone(zoneId).map((type) => type.code);
      site.removeZone(zoneId, types);
    });
  }

  #change(actor: string, id: number, change: (site: Site, tx: Tx) => void): Promise<SiteDto> {
    return this.#uow.write(actor, (tx) => {
      const site = siteWith(tx, id);
      change(site, tx);
      tx.save();
      return siteDto(tx, site);
    });
  }
}

export function siteWith(tx: Tx, id: number): Site {
  return found(tx.sites.get(id), "Site", id);
}

function siteDto(tx: Tx, site: Site): SiteDto {
  const { version: _version, ...state } = site.state;
  return {
    ...state,
    id: site.id,
    onSite: tx.visits.onSite(site.id).length,
    zones: site.zones.map((zone) => ({ id: zone.id, name: zone.state.name })),
  };
}
