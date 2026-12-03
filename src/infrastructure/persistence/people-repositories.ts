import { and, asc, desc, eq, gte, inArray, isNull, ne, or } from "drizzle-orm";
import { paged, pageWindow, type Paged } from "../../application/common/paging.js";
import type {
  DenyFilter,
  DenyListRepository,
  HostRepository,
  SearchFilter,
  SiteRepository,
  VisitorTypeRepository,
} from "../../application/repositories.js";
import { DenyEntry } from "../../domain/people/deny-entry.js";
import { Host } from "../../domain/people/host.js";
import type { VisitorType } from "../../domain/people/visitor-type.js";
import type { Site } from "../../domain/sites/site.js";
import { denyEntryMapping, hostMapping, restoreSite, restoreVisitorType, siteMapping, visitorTypeMapping } from "./mappings.js";
import { allOf, contains, countRows, groupBy, Repository } from "./repository.js";
import { denyEntries, hosts, sites, visitorTypes, zoneAccess, zones } from "./schema.js";

function codeCondition(t: typeof sites | typeof visitorTypes, { search, isActive }: SearchFilter) {
  return allOf([
    search ? or(contains(t.code, search), contains(t.name, search)) : undefined,
    isActive === undefined ? undefined : eq(t.isActive, isActive),
  ]);
}

export class SqliteSiteRepository extends Repository<Site> implements SiteRepository {
  protected readonly mapping = siteMapping;

  get(id: number): Site | undefined {
    return this.#restore(this.db.select().from(sites).where(eq(sites.id, id)).all())[0];
  }

  codeTaken(code: string): boolean {
    return countRows(this.db, sites, eq(sites.code, code)) > 0;
  }

  knownZones(zoneIds: readonly number[]): number[] {
    const rows = this.db
      .select({ id: zones.id })
      .from(zones)
      .where(inArray(zones.id, [...zoneIds]))
      .all();
    return rows.map((row) => row.id);
  }

  list(filter: SearchFilter): Paged<Site> {
    const condition = codeCondition(sites, filter);
    const { page, size, offset } = pageWindow(filter);
    const rows = this.db.select().from(sites).where(condition).orderBy(asc(sites.code)).limit(size).offset(offset).all();
    return paged(this.#restore(rows), page, size, countRows(this.db, sites, condition));
  }

  #restore(rows: readonly (typeof sites.$inferSelect)[]): Site[] {
    const ids = rows.map((row) => row.id);
    const parts = groupBy(this.db.select().from(zones).where(inArray(zones.siteId, ids)).orderBy(asc(zones.id)).all(), (row) => row.siteId);
    return rows.map((row) => this.loaded(row.id, () => restoreSite(row, parts.get(row.id) ?? [])));
  }
}

export class SqliteVisitorTypeRepository extends Repository<VisitorType> implements VisitorTypeRepository {
  protected readonly mapping = visitorTypeMapping;

  get(id: number): VisitorType | undefined {
    return this.#restore(this.db.select().from(visitorTypes).where(eq(visitorTypes.id, id)).all())[0];
  }

  codeTaken(code: string): boolean {
    return countRows(this.db, visitorTypes, eq(visitorTypes.code, code)) > 0;
  }

  withZone(zoneId: number): VisitorType[] {
    const open = this.db.select({ id: zoneAccess.visitorTypeId }).from(zoneAccess).where(eq(zoneAccess.zoneId, zoneId));
    return this.#restore(this.db.select().from(visitorTypes).where(inArray(visitorTypes.id, open)).orderBy(asc(visitorTypes.code)).all());
  }

  list(filter: SearchFilter): Paged<VisitorType> {
    const t = visitorTypes;
    const condition = codeCondition(t, filter);
    const { page, size, offset } = pageWindow(filter);
    const rows = this.db.select().from(t).where(condition).orderBy(asc(t.code)).limit(size).offset(offset).all();
    return paged(this.#restore(rows), page, size, countRows(this.db, t, condition));
  }

  #restore(rows: readonly (typeof visitorTypes.$inferSelect)[]): VisitorType[] {
    const a = zoneAccess;
    const ids = rows.map((row) => row.id);
    const open = groupBy(
      this.db.select().from(a).where(inArray(a.visitorTypeId, ids)).orderBy(asc(a.zoneId)).all(),
      (row) => row.visitorTypeId,
    );
    return rows.map((row) => this.loaded(row.id, () => restoreVisitorType(row, open.get(row.id) ?? [])));
  }
}

export class SqliteHostRepository extends Repository<Host> implements HostRepository {
  protected readonly mapping = hostMapping;

  get(id: number): Host | undefined {
    return this.#restore(this.db.select().from(hosts).where(eq(hosts.id, id)).all())[0];
  }

  emailTaken(email: string, exceptId: number): boolean {
    return countRows(this.db, hosts, and(eq(hosts.email, email), ne(hosts.id, exceptId))) > 0;
  }

  list(filter: SearchFilter): Paged<Host> {
    const h = hosts;
    const condition = allOf([
      filter.search
        ? or(contains(h.name, filter.search), contains(h.email, filter.search), contains(h.department, filter.search))
        : undefined,
      filter.isActive === undefined ? undefined : eq(h.isActive, filter.isActive),
    ]);
    const { page, size, offset } = pageWindow(filter);
    const rows = this.db.select().from(h).where(condition).orderBy(asc(h.name), asc(h.id)).limit(size).offset(offset).all();
    return paged(this.#restore(rows), page, size, countRows(this.db, h, condition));
  }

  #restore(rows: readonly (typeof hosts.$inferSelect)[]): Host[] {
    return rows.map((row) => this.loaded(row.id, () => Host.restore(row)));
  }
}

export class SqliteDenyListRepository extends Repository<DenyEntry> implements DenyListRepository {
  protected readonly mapping = denyEntryMapping;

  get(id: number): DenyEntry | undefined {
    return this.#restore(this.db.select().from(denyEntries).where(eq(denyEntries.id, id)).all())[0];
  }

  of(email: string): DenyEntry[] {
    return this.#restore(this.db.select().from(denyEntries).where(eq(denyEntries.email, email)).all());
  }

  list(filter: DenyFilter): Paged<DenyEntry> {
    const d = denyEntries;
    const { siteId, activeOn } = filter;
    const condition = allOf([
      filter.search ? or(contains(d.email, filter.search), contains(d.reason, filter.search)) : undefined,
      siteId === undefined ? undefined : or(isNull(d.siteId), eq(d.siteId, siteId)),
      activeOn === undefined ? undefined : and(isNull(d.liftedOn), or(isNull(d.until), gte(d.until, activeOn))),
    ]);
    const { page, size, offset } = pageWindow(filter);
    const rows = this.db.select().from(d).where(condition).orderBy(desc(d.id)).limit(size).offset(offset).all();
    return paged(this.#restore(rows), page, size, countRows(this.db, d, condition));
  }

  #restore(rows: readonly (typeof denyEntries.$inferSelect)[]): DenyEntry[] {
    return rows.map((row) => this.loaded(row.id, () => DenyEntry.restore(row)));
  }
}
