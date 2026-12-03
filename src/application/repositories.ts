import type { DateOnly } from "../domain/common/dates.js";
import { NotFoundError } from "../domain/common/errors.js";
import type { DenyEntry } from "../domain/people/deny-entry.js";
import type { Host } from "../domain/people/host.js";
import type { VisitorType } from "../domain/people/visitor-type.js";
import type { Evacuation } from "../domain/sites/evacuation.js";
import type { Site } from "../domain/sites/site.js";
import type { RefusalReason } from "../domain/visits/check-in.js";
import type { Denial } from "../domain/visits/denial.js";
import type { Visit, VisitStatus } from "../domain/visits/visit.js";
import type { AuditRepositories } from "./audit/audit-service.js";
import type { PageRequest, Paged } from "./common/paging.js";
import type { Transaction, UnitOfWork } from "./common/ports.js";

export interface SearchFilter extends PageRequest {
  search?: string | undefined;
  isActive?: boolean | undefined;
}

export interface SiteRepository {
  get(id: number): Site | undefined;
  codeTaken(code: string): boolean;
  /** Which of these zones exist. */
  knownZones(zoneIds: readonly number[]): number[];
  list(filter: SearchFilter): Paged<Site>;
  add(site: Site): Site;
}

export interface HostRepository {
  get(id: number): Host | undefined;
  emailTaken(email: string, exceptId: number): boolean;
  list(filter: SearchFilter): Paged<Host>;
  add(host: Host): Host;
}

export interface VisitorTypeRepository {
  get(id: number): VisitorType | undefined;
  codeTaken(code: string): boolean;
  withZone(zoneId: number): VisitorType[];
  list(filter: SearchFilter): Paged<VisitorType>;
  add(type: VisitorType): VisitorType;
}

export interface DenyFilter extends PageRequest {
  search?: string | undefined;
  siteId?: number | undefined;
  /** Entries that count on this day. */
  activeOn?: DateOnly | undefined;
}

export interface DenyListRepository {
  get(id: number): DenyEntry | undefined;
  of(email: string): DenyEntry[];
  list(filter: DenyFilter): Paged<DenyEntry>;
  add(entry: DenyEntry): DenyEntry;
}

export interface VisitFilter extends PageRequest {
  search?: string | undefined;
  siteId?: number | undefined;
  hostId?: number | undefined;
  status?: VisitStatus | undefined;
  isOverstay?: boolean | undefined;
  /** Days on which the visit was expected to start. */
  from?: DateOnly | undefined;
  to?: DateOnly | undefined;
}

export const TotalGroups = ["Site", "Host"] as const;
export type TotalGroup = (typeof TotalGroups)[number];

/** What became of the visits of a site or host in a period. */
export interface VisitTotals {
  id: number;
  visits: number;
  missed: number;
  cancelled: number;
  overstays: number;
  /** Of the visitors who left. */
  averageMinutes: number | null;
}

export interface VisitRepository {
  get(id: number): Visit | undefined;
  withBadge(badgeCode: string): Visit | undefined;
  onSite(siteId: number): Visit[];
  /** Visits that are expected or on site. */
  countOpen(filter: { siteId: number } | { hostId: number }): number;
  /** Open visits whose window is over and that weren't dealt with. */
  overdue(now: Date): Visit[];
  list(filter: VisitFilter): Paged<Visit>;
  totals(group: TotalGroup, from: DateOnly, to: DateOnly): VisitTotals[];
  add(visit: Visit): Visit;
}

export interface DenialFilter extends PageRequest {
  siteId?: number | undefined;
  visitId?: number | undefined;
  reason?: RefusalReason | undefined;
  from?: DateOnly | undefined;
  to?: DateOnly | undefined;
}

export interface DenialRepository {
  list(filter: DenialFilter): Paged<Denial>;
  add(denial: Denial): Denial;
}

export interface EvacuationFilter extends PageRequest {
  siteId?: number | undefined;
  isRunning?: boolean | undefined;
}

export interface EvacuationRepository {
  get(id: number): Evacuation | undefined;
  runningAt(siteId: number): Evacuation | undefined;
  list(filter: EvacuationFilter): Paged<Evacuation>;
  add(evacuation: Evacuation): Evacuation;
}

export interface Repositories extends AuditRepositories {
  sites: SiteRepository;
  evacuations: EvacuationRepository;
  hosts: HostRepository;
  visitorTypes: VisitorTypeRepository;
  denyList: DenyListRepository;
  visits: VisitRepository;
  denials: DenialRepository;
}

export type AppUnitOfWork = UnitOfWork<Repositories>;
export type Tx = Transaction<Repositories>;

export function found<T>(value: T | undefined, entityName: string, key: number | string): T {
  if (value === undefined) {
    throw new NotFoundError(entityName, key);
  }
  return value;
}
