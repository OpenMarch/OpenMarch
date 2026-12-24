-- Looks picked by hand for single performers in the 3D View (ADR 0010 amendment 2026-12-22): hair,
-- skin tone, body and height. Additive: an older build ignores the table, and draws everyone
-- automatic.
CREATE TABLE IF NOT EXISTS `view3d_people` (
	`marcher_id` integer PRIMARY KEY NOT NULL,
	`json_data` text NOT NULL,
	FOREIGN KEY (`marcher_id`) REFERENCES `marchers`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "view3d_people_json_data_check" CHECK(json_valid(json_data) AND json_type(json_data) = 'object')
);
