import { and, asc, avg, count, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { paged, pageWindow, type Paged } from "../../application/common/paging.js";
import type {
  DenialFilter,
  DenialRepository,
  EvacuationFilter,
  EvacuationRepository,
  Repositories,
  TotalGroup,
  VisitFilter,
  VisitRepository,
  VisitTotals,
} from "../../application/repositories.js";
import { addDays, startOfDay, type DateOnly } from "../../domain/common/dates.js";
import type { Evacuation } from "../../domain/sites/evacuation.js";
import type { Denial } from "../../domain/visits/denial.js";
import type { Visit } from "../../domain/visits/visit.js";
import { SqliteAuditRepository } from "./audit-repository.js";
import { denialMapping, evacuationMapping, restoreDenial, restoreEvacuation, restoreVisit, visitMapping } from "./mappings.js";
import {
  SqliteDenyListRepository,
  SqliteHostRepository,
  SqliteSiteRepository,
  SqliteVisitorTypeRepository,
} from "./people-repositories.js";
import { allOf, contains, countRows, groupBy, Repository } from "./repository.js";
import { denials, evacuations, evacuees, visits } from "./schema.js";
import type { RepositoryContext } from "./unit-of-work.js";

function onDays(column: typeof visits.expectedFrom | typeof denials.deniedAt, from?: DateOnly, to?: DateOnly): SQL | undefined {
  return allOf([
    from === undefined ? undefined : gte(column, startOfDay(from)),
    to === undefined ? undefined : lt(column, startOfDay(addDays(to, 1))),
  ]);
}

export class SqliteVisitRepository extends Repository<Visit> implements VisitRepository {
  protected readonly mapping = visitMapping;

  get(id: number): Visit | undefined {
    return this.#find(eq(visits.id, id))[0];
  }

  withBadge(badgeCode: string): Visit | undefined {
    return this.#find(eq(visits.badgeCode, badgeCode))[0];
  }

  onSite(siteId: number): Visit[] {
    return this.#find(and(eq(visits.siteId, siteId), eq(visits.status, "OnSite")));
  }

  countOpen(filter: { siteId: number } | { hostId: number }): number {
    const owner = "siteId" in filter ? eq(visits.siteId, filter.siteId) : eq(visits.hostId, filter.hostId);
    return countRows(this.db, visits, and(owner, inArray(visits.status, ["Expected", "OnSite"])));
  }

  overdue(now: Date): Visit[] {
    const open = or(eq(visits.status, "Expected"), and(eq(visits.status, "OnSite"), eq(visits.isOverstay, false)));
    return this.#find(and(open, lt(visits.expectedUntil, now)));
  }

  list(filter: VisitFilter): Paged<Visit> {
    const v = visits;
    const { search } = filter;
    const condition = allOf([
      search ? or(contains(v.visitorName, search), contains(v.email, search), contains(v.company, search)) : undefined,
      filter.siteId === undefined ? undefined : eq(v.siteId, filter.siteId),
      filter.hostId === undefined ? undefined : eq(v.hostId, filter.hostId),
      filter.status === undefined ? undefined : eq(v.status, filter.status),
      filter.isOverstay === undefined ? undefined : eq(v.isOverstay, filter.isOverstay),
      onDays(v.expectedFrom, filter.from, filter.to),
    ]);
    const { page, size, offset } = pageWindow(filter);
    const rows = this.db.select().from(v).where(condition).orderBy(desc(v.expectedFrom), desc(v.id)).limit(size).offset(offset).all();
    return paged(this.#restore(rows), page, size, countRows(this.db, v, condition));
  }

  totals(group: TotalGroup, from: DateOnly, to: DateOnly): VisitTotals[] {
    const v = visits;
    const id = group === "Site" ? v.siteId : v.hostId;
    const countIf = (condition: SQL) => sql`sum(case when ${condition} then 1 else 0 end)`.mapWith(Number);
    return this.db
      .select({
        id,
        visits: count(v.checkedInAt),
        missed: countIf(eq(v.status, "Missed")),
        cancelled: countIf(eq(v.status, "Cancelled")),
        overstays: countIf(eq(v.isOverstay, true)),
        averageMinutes: sql<number | null>`round(${avg(sql`(julianday(${v.checkedOutAt}) - julianday(${v.checkedInAt})) * 1440`)})`,
      })
      .from(v)
      .where(onDays(v.expectedFrom, from, to))
      .groupBy(id)
      .orderBy(asc(id))
      .all();
  }

  #find(condition: SQL | undefined): Visit[] {
    return this.#restore(this.db.select().from(visits).where(condition).orderBy(asc(visits.visitorName), asc(visits.id)).all());
  }

  #restore(rows: readonly (typeof visits.$inferSelect)[]): Visit[] {
    return rows.map((row) => this.loaded(row.id, () => restoreVisit(row)));
  }
}

export class SqliteDenialRepository extends Repository<Denial> implements DenialRepository {
  protected readonly mapping = denialMapping;

  list(filter: DenialFilter): Paged<Denial> {
    const d = denials;
    const condition = allOf([
      filter.siteId === undefined ? undefined : eq(d.siteId, filter.siteId),
      filter.visitId === undefined ? undefined : eq(d.visitId, filter.visitId),
      filter.reason === undefined ? undefined : eq(d.reason, filter.reason),
      onDays(d.deniedAt, filter.from, filter.to),
    ]);
    const { page, size, offset } = pageWindow(filter);
    const rows = this.db.select().from(d).where(condition).orderBy(desc(d.id)).limit(size).offset(offset).all();
    const refused = rows.map((row) => this.loaded(row.id, () => restoreDenial(row)));
    return paged(refused, page, size, countRows(this.db, d, condition));
  }
}

export class SqliteEvacuationRepository extends Repository<Evacuation> implements EvacuationRepository {
  protected readonly mapping = evacuationMapping;

  get(id: number): Evacuation | undefined {
    return this.#restore(this.db.select().from(evacuations).where(eq(evacuations.id, id)).all())[0];
  }

  runningAt(siteId: number): Evacuation | undefined {
    const condition = and(eq(evacuations.siteId, siteId), isNull(evacuations.endedAt));
    return this.#restore(this.db.select().from(evacuations).where(condition).all())[0];
  }

  list(filter: EvacuationFilter): Paged<Evacuation> {
    const e = evacuations;
    const { siteId, isRunning } = filter;
    const condition = allOf([
      siteId === undefined ? undefined : eq(e.siteId, siteId),
      isRunning === undefined ? undefined : isRunning ? isNull(e.endedAt) : isNotNull(e.endedAt),
    ]);
    const { page, size, offset } = pageWindow(filter);
    const rows = this.db.select().from(e).where(condition).orderBy(desc(e.id)).limit(size).offset(offset).all();
    return paged(this.#restore(rows), page, size, countRows(this.db, e, condition));
  }

  #restore(rows: readonly (typeof evacuations.$inferSelect)[]): Evacuation[] {
    const ids = rows.map((row) => row.id);
    const found = this.db.select().from(evacuees).where(inArray(evacuees.evacuationId, ids)).orderBy(asc(evacuees.id)).all();
    const people = groupBy(found, (row) => row.evacuationId);
    return rows.map((row) => this.loaded(row.id, () => restoreEvacuation(row, people.get(row.id) ?? [])));
  }
}

export function createRepositories(context: RepositoryContext): Repositories {
  return {
    sites: new SqliteSiteRepository(context),
    evacuations: new SqliteEvacuationRepository(context),
    hosts: new SqliteHostRepository(context),
    visitorTypes: new SqliteVisitorTypeRepository(context),
    denyList: new SqliteDenyListRepository(context),
    visits: new SqliteVisitRepository(context),
    denials: new SqliteDenialRepository(context),
    audit: new SqliteAuditRepository(context.db),
  };
}
