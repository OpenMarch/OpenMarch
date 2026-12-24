-- How the show's groups look in the 3D View, apart from its venue (ADR 0010 amendment 2026-12-22):
-- each group's hair. Additive: an older build ignores the table, and draws everyone's own hair.
CREATE TABLE IF NOT EXISTS `view3d_looks` (
	`id` integer PRIMARY KEY NOT NULL,
	`json_data` text NOT NULL,
	CONSTRAINT "view3d_looks_id_check" CHECK(id = 1),
	CONSTRAINT "view3d_looks_json_data_check" CHECK(json_valid(json_data) AND json_type(json_data) = 'object')
);
