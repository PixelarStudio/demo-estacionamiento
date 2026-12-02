CREATE TABLE `lecturas_pendientes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`patente` text NOT NULL,
	`leida_en` integer NOT NULL,
	`foto_url` text,
	`aviso` text,
	`resuelta_en` integer,
	`resolucion` text,
	`ticket_id` integer,
	`estadia_id` integer,
	`usuario_id` integer,
	`nota` text,
	FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`estadia_id`) REFERENCES `estadias_abonado`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`usuario_id`) REFERENCES `usuarios`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ix_lecturas_leida` ON `lecturas_pendientes` (`leida_en`);--> statement-breakpoint
CREATE UNIQUE INDEX `ux_lectura_pendiente` ON `lecturas_pendientes` (`patente`) WHERE "lecturas_pendientes"."resuelta_en" IS NULL;--> statement-breakpoint
ALTER TABLE `abonados` ADD `tipo` text DEFAULT 'abonado' NOT NULL;--> statement-breakpoint
ALTER TABLE `abonados` ADD `motivo` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `abonados` ADD `exento_hasta` text;--> statement-breakpoint
ALTER TABLE `configuracion` ADD `camara_confirma` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `estadias_abonado` ADD `tipo` text DEFAULT 'abonado' NOT NULL;--> statement-breakpoint
ALTER TABLE `estadias_abonado` ADD `ticket_anulado_id` integer REFERENCES tickets(id);