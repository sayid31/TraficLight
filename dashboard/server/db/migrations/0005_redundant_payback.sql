CREATE TABLE `cctv_tambahan` (
	`id` text PRIMARY KEY NOT NULL,
	`nama` text NOT NULL,
	`lokasi` text DEFAULT '' NOT NULL,
	`url` text NOT NULL,
	`aktif` integer DEFAULT true NOT NULL,
	`dibuat_oleh` text,
	`dibuat_pada` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `simpang` (
	`id` text PRIMARY KEY NOT NULL,
	`nama` text NOT NULL,
	`daerah` text NOT NULL,
	`dibuat_oleh` text,
	`dibuat_pada` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `simpang_kaki` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`simpang_id` text NOT NULL,
	`arah` text,
	`kamera_id` text NOT NULL,
	`urutan` integer DEFAULT 0 NOT NULL,
	`zona` text,
	FOREIGN KEY (`simpang_id`) REFERENCES `simpang`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `simpang_kaki_kamera_uq` ON `simpang_kaki` (`kamera_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `simpang_kaki_arah_uq` ON `simpang_kaki` (`simpang_id`,`arah`);