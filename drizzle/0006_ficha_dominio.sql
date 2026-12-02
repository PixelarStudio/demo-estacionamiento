CREATE INDEX `ix_estadias_patente` ON `estadias_abonado` (`patente`,`entrada_en`);--> statement-breakpoint
CREATE INDEX `ix_estadias_abonado` ON `estadias_abonado` (`abonado_id`,`entrada_en`);--> statement-breakpoint
CREATE INDEX `ix_mov_abonado` ON `movimientos_caja` (`abonado_id`,`creado_en`) WHERE "movimientos_caja"."abonado_id" IS NOT NULL;