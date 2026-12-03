import { customType, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/** A moment stored as ISO text, so it sorts and compares in SQL. */
const moment = customType<{ data: Date; driverData: string }>({
  dataType: () => "text",
  toDriver: (value) => value.toISOString(),
  fromDriver: (value) => new Date(value),
});

export const auditEntries = sqliteTable(
  "audit_entries",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    action: text("action").notNull(),
    summary: text("summary").notNull(),
    changes: text("changes").notNull(),
    actor: text("actor").notNull(),
    occurredAt: text("occurred_at").notNull(),
  },
  (t) => [index("ix_audit_entries_entity").on(t.entityType, t.entityId), index("ix_audit_entries_occurred_at").on(t.occurredAt)],
);

export const sites = sqliteTable(
  "sites",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    version: integer("version").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    maxOccupancy: integer("max_occupancy").notNull(),
    isActive: integer("is_active", { mode: "boolean" }).notNull(),
  },
  (t) => [uniqueIndex("ux_sites_code").on(t.code)],
);

export const zones = sqliteTable(
  "zones",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    siteId: integer("site_id")
      .notNull()
      .references(() => sites.id),
    name: text("name").notNull(),
  },
  (t) => [index("ix_zones_site").on(t.siteId)],
);

export const hosts = sqliteTable(
  "hosts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    version: integer("version").notNull(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    department: text("department"),
    isActive: integer("is_active", { mode: "boolean" }).notNull(),
  },
  (t) => [uniqueIndex("ux_hosts_email").on(t.email)],
);

export const visitorTypes = sqliteTable(
  "visitor_types",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    version: integer("version").notNull(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    isActive: integer("is_active", { mode: "boolean" }).notNull(),
  },
  (t) => [uniqueIndex("ux_visitor_types_code").on(t.code)],
);

export const zoneAccess = sqliteTable(
  "zone_access",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    visitorTypeId: integer("visitor_type_id")
      .notNull()
      .references(() => visitorTypes.id),
    zoneId: integer("zone_id")
      .notNull()
      .references(() => zones.id),
  },
  (t) => [uniqueIndex("ux_zone_access").on(t.visitorTypeId, t.zoneId), index("ix_zone_access_zone").on(t.zoneId)],
);

export const denyEntries = sqliteTable(
  "deny_entries",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    version: integer("version").notNull(),
    email: text("email").notNull(),
    reason: text("reason").notNull(),
    siteId: integer("site_id").references(() => sites.id),
    until: text("until"),
    addedOn: text("added_on").notNull(),
    addedBy: text("added_by").notNull(),
    liftedOn: text("lifted_on"),
  },
  (t) => [index("ix_deny_entries_email").on(t.email)],
);

export const visits = sqliteTable(
  "visits",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    version: integer("version").notNull(),
    siteId: integer("site_id")
      .notNull()
      .references(() => sites.id),
    hostId: integer("host_id")
      .notNull()
      .references(() => hosts.id),
    visitorTypeId: integer("visitor_type_id")
      .notNull()
      .references(() => visitorTypes.id),
    visitorName: text("visitor_name").notNull(),
    email: text("email").notNull(),
    company: text("company"),
    expectedFrom: moment("expected_from").notNull(),
    expectedUntil: moment("expected_until").notNull(),
    status: text("status").notNull(),
    badgeCode: text("badge_code"),
    zones: text("zones", { mode: "json" }).$type<string[]>().notNull(),
    checkedInAt: moment("checked_in_at"),
    checkedOutAt: moment("checked_out_at"),
    isOverstay: integer("is_overstay", { mode: "boolean" }).notNull(),
  },
  (t) => [
    uniqueIndex("ux_visits_badge").on(t.badgeCode),
    index("ix_visits_site").on(t.siteId, t.status),
    index("ix_visits_host").on(t.hostId, t.status),
    index("ix_visits_expected_from").on(t.expectedFrom),
  ],
);

export const evacuations = sqliteTable(
  "evacuations",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    version: integer("version").notNull(),
    siteId: integer("site_id")
      .notNull()
      .references(() => sites.id),
    startedAt: moment("started_at").notNull(),
    startedBy: text("started_by").notNull(),
    endedAt: moment("ended_at"),
  },
  (t) => [index("ix_evacuations_site").on(t.siteId)],
);

export const evacuees = sqliteTable(
  "evacuees",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    evacuationId: integer("evacuation_id")
      .notNull()
      .references(() => evacuations.id),
    visitId: integer("visit_id")
      .notNull()
      .references(() => visits.id),
    safeAt: moment("safe_at"),
    safeBy: text("safe_by"),
  },
  (t) => [uniqueIndex("ux_evacuees_visit").on(t.evacuationId, t.visitId)],
);

export const denials = sqliteTable(
  "denials",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    version: integer("version").notNull(),
    visitId: integer("visit_id")
      .notNull()
      .references(() => visits.id),
    siteId: integer("site_id")
      .notNull()
      .references(() => sites.id),
    reason: text("reason").notNull(),
    deniedAt: moment("denied_at").notNull(),
    deniedBy: text("denied_by").notNull(),
  },
  (t) => [index("ix_denials_site").on(t.siteId)],
);
