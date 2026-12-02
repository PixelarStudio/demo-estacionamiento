CREATE TABLE `fotos_lectura` (
	`externo_id` text PRIMARY KEY NOT NULL,
	`datos` blob NOT NULL,
	`creado_en` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ix_fotos_creado` ON `fotos_lectura` (`creado_en`);--> statement-breakpoint
ALTER TABLE `eventos_camara` ADD `sugerido_ticket_id` integer REFERENCES tickets(id);--> statement-breakpoint
ALTER TABLE `eventos_camara` ADD `sugerencia_resultado` text;--> statement-breakpoint
ALTER TABLE `eventos_camara` ADD `sugerencia_por_id` integer REFERENCES usuarios(id);--> statement-breakpoint
CREATE INDEX `ix_eventos_sugerencia_pendiente` ON `eventos_camara` (`recibido_en`) WHERE "eventos_camara"."sugerido_ticket_id" IS NOT NULL AND "eventos_camara"."sugerencia_resultado" IS NULL;--> statement-breakpoint
ALTER TABLE `tickets` ADD `patente_leida` text;--> statement-breakpoint
ALTER TABLE `tickets` ADD `patente_a_revisar` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `ix_tickets_salida` ON `tickets` (`salida_en`);--> statement-breakpoint
CREATE INDEX `ix_tickets_revisar_en` ON `tickets` (`revisar_en`) WHERE "tickets"."revisar_en" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `ix_tickets_patente_a_revisar` ON `tickets` (`ingreso_en`) WHERE "tickets"."patente_a_revisar" = 1;--> statement-breakpoint
CREATE INDEX `ix_estadias_salida` ON `estadias_abonado` (`salida_en`);--> statement-breakpoint
CREATE INDEX `ix_lecturas_resuelta` ON `lecturas_pendientes` (`resuelta_en`);