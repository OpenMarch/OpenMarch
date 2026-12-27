-- A performer's lock, as `items.locked` (0020) is for a prop or equipment: kept from being selected
-- or moved on the field until it's unlocked. Existing performers stay unlocked. An older build
-- ignores the column and plays the show the same, so the file keeps its version, as with 0020.
ALTER TABLE `marchers` ADD `locked` integer DEFAULT false NOT NULL;
