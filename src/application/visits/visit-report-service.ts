import { z } from "zod";
import type { Visit } from "../../domain/visits/visit.js";
import { toCsv, type CsvColumns } from "../common/csv.js";
import { mapPage, pageOf, type Paged } from "../common/paging.js";
import { periodOf, periodQuery } from "../common/period.js";
import { pagingShape, parse, query } from "../common/validation.js";
import { hostWith } from "../people/host-service.js";
import { TotalGroups, type AppUnitOfWork, type Tx, type VisitTotals } from "../repositories.js";
import { siteWith } from "../sites/site-service.js";

const totalsQuery = z.object({ by: query.oneOf(TotalGroups), ...pagingShape });

export interface PersonOnSiteDto {
  visitId: number;
  visitorName: string;
  company: string | null;
  hostName: string;
  badgeCode: string | null;
  zones: string[];
  checkedInAt: Date | null;
  isOverstay: boolean;
}

/** Everybody who has to come out of a site. */
export interface EvacuationListDto {
  siteCode: string;
  at: Date;
  count: number;
  people: PersonOnSiteDto[];
}

export type VisitTotalsDto = VisitTotals & { name: string };

const csvColumns: CsvColumns<PersonOnSiteDto> = {
  Visitor: (person) => person.visitorName,
  Company: (person) => person.company,
  Host: (person) => person.hostName,
  Badge: (person) => person.badgeCode,
  Zones: (person) => person.zones.join("; "),
  "Checked in": (person) => person.checkedInAt,
};

export function personOnSite(tx: Tx, visit: Visit): PersonOnSiteDto {
  const { visitorName, company, hostId, badgeCode, zones, checkedInAt, isOverstay } = visit.state;
  const hostName = hostWith(tx, hostId).state.name;
  return { visitId: visit.id, visitorName, company, hostName, badgeCode, zones, checkedInAt, isOverstay };
}

export class VisitReportService {
  readonly #uow: AppUnitOfWork;

  constructor(uow: AppUnitOfWork) {
    this.#uow = uow;
  }

  /** Never paged, because nobody can be missing from it. */
  evacuationList(siteId: number): EvacuationListDto {
    return this.#uow.read((tx) => {
      const site = siteWith(tx, siteId);
      const people = tx.visits.onSite(siteId).map((visit) => personOnSite(tx, visit));
      return { siteCode: site.code, at: tx.now, count: people.length, people };
    });
  }

  exportEvacuationList(siteId: number): string {
    return toCsv(csvColumns, this.evacuationList(siteId).people);
  }

  /** What became of the visits in a period, per site or per host. */
  totals(input: unknown): Paged<VisitTotalsDto> {
    const request = parse(periodQuery, input);
    const { by = "Site", ...page } = parse(totalsQuery, input);
    return this.#uow.read((tx) => {
      const { from, to } = periodOf(request, tx.now);
      const nameOf = (id: number) => (by === "Site" ? siteWith(tx, id) : hostWith(tx, id)).state.name;
      return mapPage(pageOf(tx.visits.totals(by, from, to), page), (totals) => ({ ...totals, name: nameOf(totals.id) }));
    });
  }
}
