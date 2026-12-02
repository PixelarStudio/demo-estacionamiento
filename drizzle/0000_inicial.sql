CREATE TABLE `auditoria` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`usuario_id` integer,
	`accion` text NOT NULL,
	`detalle` text,
	`creado_en` integer NOT NULL,
	FOREIGN KEY (`usuario_id`) REFERENCES `usuarios`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ix_auditoria_creado` ON `auditoria` (`creado_en`);--> statement-breakpoint
CREATE TABLE `cajas` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`abierta_por_id` integer NOT NULL,
	`abierta_en` integer NOT NULL,
	`saldo_inicial` integer NOT NULL,
	`cerrada_por_id` integer,
	`cerrada_en` integer,
	`efectivo_esperado` integer,
	`efectivo_contado` integer,
	`diferencia` integer,
	FOREIGN KEY (`abierta_por_id`) REFERENCES `usuarios`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cerrada_por_id`) REFERENCES `usuarios`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ux_caja_abierta` ON `cajas` (("cerrada_en" IS NULL)) WHERE "cajas"."cerrada_en" IS NULL;--> statement-breakpoint
CREATE INDEX `ix_cajas_cerrada` ON `cajas` (`cerrada_en`);--> statement-breakpoint
CREATE TABLE `configuracion` (
	`id` integer PRIMARY KEY NOT NULL,
	`capacidad` integer DEFAULT 28 NOT NULL,
	`primer_corte_min` integer DEFAULT 60 NOT NULL,
	`fraccion_min` integer DEFAULT 30 NOT NULL,
	`tolerancia_min` integer DEFAULT 9 NOT NULL,
	`estadia_horas` integer DEFAULT 5 NOT NULL,
	`ventana_salida_min` integer DEFAULT 4 NOT NULL,
	`negocio` text DEFAULT 'Estacionamiento' NOT NULL,
	`direccion` text DEFAULT '' NOT NULL,
	`telefono` text DEFAULT '' NOT NULL,
	`pie` text DEFAULT 'Muchas gracias por elegirnos' NOT NULL,
	`imprimir_foto` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE `eventos_camara` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`camara` text NOT NULL,
	`patente` text NOT NULL,
	`confianza` real,
	`foto_url` text,
	`recibido_en` integer NOT NULL,
	`ticket_id` integer,
	`mensaje` text NOT NULL,
	`alerta` integer DEFAULT false NOT NULL,
	`simulado` integer DEFAULT false NOT NULL,
	`externo_id` text,
	FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `eventos_camara_externo_id_unique` ON `eventos_camara` (`externo_id`);--> statement-breakpoint
CREATE INDEX `ix_eventos_recibido` ON `eventos_camara` (`recibido_en`);--> statement-breakpoint
CREATE TABLE `movimientos_caja` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`caja_id` integer NOT NULL,
	`tipo` text NOT NULL,
	`concepto` text NOT NULL,
	`monto` integer NOT NULL,
	`medio` text NOT NULL,
	`ticket_id` integer,
	`usuario_id` integer,
	`creado_en` integer NOT NULL,
	FOREIGN KEY (`caja_id`) REFERENCES `cajas`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`ticket_id`) REFERENCES `tickets`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`usuario_id`) REFERENCES `usuarios`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ix_mov_caja` ON `movimientos_caja` (`caja_id`);--> statement-breakpoint
CREATE INDEX `ix_mov_creado` ON `movimientos_caja` (`creado_en`);--> statement-breakpoint
CREATE TABLE `sesiones` (
	`id` text PRIMARY KEY NOT NULL,
	`usuario_id` integer NOT NULL,
	`expira_en` integer NOT NULL,
	`creado_en` integer NOT NULL,
	`user_agent` text,
	FOREIGN KEY (`usuario_id`) REFERENCES `usuarios`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ix_sesiones_usuario` ON `sesiones` (`usuario_id`);--> statement-breakpoint
CREATE TABLE `tarifas` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`codigo` text NOT NULL,
	`precio_hora` integer NOT NULL,
	`activa` integer DEFAULT true NOT NULL,
	`orden` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tarifas_codigo_unique` ON `tarifas` (`codigo`);--> statement-breakpoint
CREATE TABLE `tickets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`patente` text NOT NULL,
	`tarifa_id` integer NOT NULL,
	`ingreso_en` integer NOT NULL,
	`ingreso_origen` text NOT NULL,
	`ingreso_usuario_id` integer,
	`estado` text NOT NULL,
	`pagado_en` integer,
	`salida_limite_en` integer,
	`salida_en` integer,
	`salida_origen` text,
	`minutos` integer,
	`horas_cobradas` real,
	`precio_hora` integer,
	`monto` integer,
	`caja_id` integer,
	`medio_pago` text,
	`cobrado_por_id` integer,
	`foto_ingreso_url` text,
	`foto_salida_url` text,
	`anulado_motivo` text,
	`anulado_por_id` integer,
	FOREIGN KEY (`tarifa_id`) REFERENCES `tarifas`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`ingreso_usuario_id`) REFERENCES `usuarios`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`caja_id`) REFERENCES `cajas`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cobrado_por_id`) REFERENCES `usuarios`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`anulado_por_id`) REFERENCES `usuarios`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `ix_tickets_estado` ON `tickets` (`estado`);--> statement-breakpoint
CREATE INDEX `ix_tickets_patente` ON `tickets` (`patente`);--> statement-breakpoint
CREATE INDEX `ix_tickets_pagado` ON `tickets` (`pagado_en`);--> statement-breakpoint
CREATE INDEX `ix_tickets_ingreso` ON `tickets` (`ingreso_en`);--> statement-breakpoint
CREATE UNIQUE INDEX `ux_ticket_activo` ON `tickets` (`patente`) WHERE "tickets"."estado" IN ('en_playa', 'pagado');--> statement-breakpoint
CREATE TABLE `usuarios` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`usuario` text NOT NULL,
	`nombre` text NOT NULL,
	`hash_password` text NOT NULL,
	`rol` text NOT NULL,
	`activo` integer DEFAULT true NOT NULL,
	`intentos_fallidos` integer DEFAULT 0 NOT NULL,
	`bloqueado_hasta` integer,
	`creado_en` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `usuarios_usuario_unique` ON `usuarios` (`usuario`);