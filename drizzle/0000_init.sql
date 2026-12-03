CREATE TABLE `audit_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`action` text NOT NULL,
	`summary` text NOT NULL,
	`changes` text NOT NULL,
	`actor` text NOT NULL,
	`occurred_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ix_audit_entries_entity` ON `audit_entries` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `ix_audit_entries_occurred_at` ON `audit_entries` (`occurred_at`);--> statement-breakpoint
CREATE TABLE `denials` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`version` integer NOT NULL,
	`visit_id` integer NOT NULL,
	`site_id` integer NOT NULL,
	`reason` text NOT NULL,
	`denied_at` text NOT NULL,
	`denied_by` text NOT NULL,
	FOREIGN KEY (`visit_id`) REFERENCES `visits`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ix_denials_site` ON `denials` (`site_id`);--> statement-breakpoint
CREATE TABLE `deny_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`version` integer NOT NULL,
	`email` text NOT NULL,
	`reason` text NOT NULL,
	`site_id` integer,
	`until` text,
	`added_on` text NOT NULL,
	`added_by` text NOT NULL,
	`lifted_on` text,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ix_deny_entries_email` ON `deny_entries` (`email`);--> statement-breakpoint
CREATE TABLE `evacuations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`version` integer NOT NULL,
	`site_id` integer NOT NULL,
	`started_at` text NOT NULL,
	`started_by` text NOT NULL,
	`ended_at` text,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ix_evacuations_site` ON `evacuations` (`site_id`);--> statement-breakpoint
CREATE TABLE `evacuees` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`evacuation_id` integer NOT NULL,
	`visit_id` integer NOT NULL,
	`safe_at` text,
	`safe_by` text,
	FOREIGN KEY (`evacuation_id`) REFERENCES `evacuations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`visit_id`) REFERENCES `visits`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ux_evacuees_visit` ON `evacuees` (`evacuation_id`,`visit_id`);--> statement-breakpoint
CREATE TABLE `hosts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`version` integer NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`department` text,
	`is_active` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ux_hosts_email` ON `hosts` (`email`);--> statement-breakpoint
CREATE TABLE `sites` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`version` integer NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`max_occupancy` integer NOT NULL,
	`is_active` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ux_sites_code` ON `sites` (`code`);--> statement-breakpoint
CREATE TABLE `visitor_types` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`version` integer NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`is_active` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ux_visitor_types_code` ON `visitor_types` (`code`);--> statement-breakpoint
CREATE TABLE `visits` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`version` integer NOT NULL,
	`site_id` integer NOT NULL,
	`host_id` integer NOT NULL,
	`visitor_type_id` integer NOT NULL,
	`visitor_name` text NOT NULL,
	`email` text NOT NULL,
	`company` text,
	`expected_from` text NOT NULL,
	`expected_until` text NOT NULL,
	`status` text NOT NULL,
	`badge_code` text,
	`zones` text NOT NULL,
	`checked_in_at` text,
	`checked_out_at` text,
	`is_overstay` integer NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`host_id`) REFERENCES `hosts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`visitor_type_id`) REFERENCES `visitor_types`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ux_visits_badge` ON `visits` (`badge_code`);--> statement-breakpoint
CREATE INDEX `ix_visits_site` ON `visits` (`site_id`,`status`);--> statement-breakpoint
CREATE INDEX `ix_visits_host` ON `visits` (`host_id`,`status`);--> statement-breakpoint
CREATE INDEX `ix_visits_expected_from` ON `visits` (`expected_from`);--> statement-breakpoint
CREATE TABLE `zone_access` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`visitor_type_id` integer NOT NULL,
	`zone_id` integer NOT NULL,
	FOREIGN KEY (`visitor_type_id`) REFERENCES `visitor_types`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`zone_id`) REFERENCES `zones`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ux_zone_access` ON `zone_access` (`visitor_type_id`,`zone_id`);--> statement-breakpoint
CREATE INDEX `ix_zone_access_zone` ON `zone_access` (`zone_id`);--> statement-breakpoint
CREATE TABLE `zones` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`site_id` integer NOT NULL,
	`name` text NOT NULL,
	FOREIGN KEY (`site_id`) REFERENCES `sites`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ix_zones_site` ON `zones` (`site_id`);