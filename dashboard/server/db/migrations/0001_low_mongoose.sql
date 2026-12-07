CREATE TABLE `penanda_versi` (
	`id` text PRIMARY KEY NOT NULL,
	`kamera_id` text NOT NULL,
	`nomor` integer NOT NULL,
	`konfig_json` text NOT NULL,
	`catatan` text,
	`penulis_id` text NOT NULL,
	`penulis_nama` text NOT NULL,
	`penulis_email` text NOT NULL,
	`dibuat_pada` integer NOT NULL,
	`dari_versi` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `penanda_versi_kamera_nomor_uq` ON `penanda_versi` (`kamera_id`,`nomor`);