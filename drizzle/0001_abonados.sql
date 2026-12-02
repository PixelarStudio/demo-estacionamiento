CREATE TABLE `abonado_patentes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`abonado_id` integer NOT NULL,
	`patente` text NOT NULL,
	FOREIGN KEY (`abonado_id`) REFERENCES `abonados`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ux_abonado_patente` ON `abonado_patentes` (`patente`);--> statement-breakpoint
CREATE INDEX `ix_abonado_patentes_abonado` ON `abonado_patentes` (`abonado_id`);--> statement-breakpoint
CREATE TABLE `abonados` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`nombre` text NOT NULL,
	`telefono` text DEFAULT '' NOT NULL,
	`notas` text DEFAULT '' NOT NULL,
	`cuota_mensual` integer NOT NULL,
	`vigente_hasta` text,
	`activo` integer DEFAULT true NOT NULL,
	`creado_en` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `estadias_abonado` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`abonado_id` integer NOT NULL,
	`patente` text NOT NULL,
	`entrada_en` integer NOT NULL,
	`entrada_origen` text NOT NULL,
	`entrada_usuario_id` integer,
	`salida_en` integer,
	`salida_origen` text,
	`foto_entrada_url` text,
	`foto_salida_url` text,
	`con_cuota_vencida` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`abonado_id`) REFERENCES `abonados`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`entrada_usuario_id`) REFERENCES `usuarios`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ix_estadias_entrada` ON `estadias_abonado` (`entrada_en`);--> statement-breakpoint
CREATE UNIQUE INDEX `ux_estadia_abierta` ON `estadias_abonado` (`patente`) WHERE "estadias_abonado"."salida_en" IS NULL;--> statement-breakpoint
ALTER TABLE `configuracion` ADD `abono_gracia_dias` integer DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE `configuracion` ADD `abono_vencido_cobra` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `movimientos_caja` ADD `abonado_id` integer REFERENCES abonados(id);