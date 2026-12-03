import type { AggregateRoot } from "../../domain/common/entity.js";
import type { DenyEntry } from "../../domain/people/deny-entry.js";
import type { Host } from "../../domain/people/host.js";
import { VisitorType, ZoneAccess } from "../../domain/people/visitor-type.js";
import { Evacuation, Evacuee } from "../../domain/sites/evacuation.js";
import { Site, Zone } from "../../domain/sites/site.js";
import type { RefusalReason } from "../../domain/visits/check-in.js";
import { Denial } from "../../domain/visits/denial.js";
import { Visit, type VisitStatus } from "../../domain/visits/visit.js";
import type { AggregateMapping, ChildMapping, VersionedTable } from "./change-tracker.js";
import { denials, denyEntries, evacuations, evacuees, hosts, sites, visitorTypes, visits, zoneAccess, zones } from "./schema.js";

function mapping<A extends AggregateRoot & { state: { id: number; version: number } }>(
  entityType: string,
  table: VersionedTable,
  children: readonly ChildMapping<A>[] = [],
): AggregateMapping<A> {
  return {
    entityType,
    table,
    row: ({ state }) => {
      const { id: _id, version: _version, ...row } = state;
      return row;
    },
    children,
  };
}

export const hostMapping = mapping<Host>("Host", hosts);
export const denyEntryMapping = mapping<DenyEntry>("DenyEntry", denyEntries);
export const visitMapping = mapping<Visit>("Visit", visits);
export const denialMapping = mapping<Denial>("Denial", denials);

export const siteMapping = mapping<Site>("Site", sites, [
  {
    entityType: "Zone",
    table: zones,
    rows: (site) => site.zones.map((zone) => ({ entity: zone, row: { siteId: site.id, ...zone.state } })),
  },
]);

export const visitorTypeMapping = mapping<VisitorType>("VisitorType", visitorTypes, [
  {
    entityType: "ZoneAccess",
    table: zoneAccess,
    rows: (type) => type.access.map((access) => ({ entity: access, row: { visitorTypeId: type.id, ...access.state } })),
  },
]);

export const evacuationMapping = mapping<Evacuation>("Evacuation", evacuations, [
  {
    entityType: "Evacuee",
    table: evacuees,
    rows: (evacuation) => evacuation.people.map((person) => ({ entity: person, row: { evacuationId: evacuation.id, ...person.state } })),
  },
]);

export function restoreEvacuation(row: typeof evacuations.$inferSelect, people: readonly (typeof evacuees.$inferSelect)[]): Evacuation {
  return Evacuation.restore(
    row,
    people.map(({ id, evacuationId: _evacuation, ...state }) => new Evacuee(id, state)),
  );
}

export function restoreSite(row: typeof sites.$inferSelect, parts: readonly (typeof zones.$inferSelect)[]): Site {
  return Site.restore(
    row,
    parts.map((zone) => new Zone(zone.id, zone.name)),
  );
}

export function restoreVisitorType(row: typeof visitorTypes.$inferSelect, open: readonly (typeof zoneAccess.$inferSelect)[]): VisitorType {
  return VisitorType.restore(
    row,
    open.map((access) => new ZoneAccess(access.id, access.zoneId)),
  );
}

export function restoreVisit(row: typeof visits.$inferSelect): Visit {
  return Visit.restore({ ...row, status: row.status as VisitStatus });
}

export function restoreDenial(row: typeof denials.$inferSelect): Denial {
  return Denial.restore({ ...row, reason: row.reason as RefusalReason });
}
