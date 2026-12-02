ALTER TABLE `tickets` ADD `revisar_motivo` text;--> statement-breakpoint
ALTER TABLE `tickets` ADD `revisar_nota` text;--> statement-breakpoint
ALTER TABLE `tickets` ADD `revisar_por_id` integer REFERENCES usuarios(id);--> statement-breakpoint
ALTER TABLE `tickets` ADD `revisar_en` integer;