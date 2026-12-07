CREATE TABLE `sampel_detik` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kamera_id` text NOT NULL,
	`waktu` integer NOT NULL,
	`sumber` text NOT NULL,
	`antrean_persen` real,
	`total_di_zona` real NOT NULL,
	`per_kelas` text NOT NULL,
	`masuk` integer NOT NULL,
	`keluar` integer NOT NULL,
	`menunggu` real NOT NULL,
	`fps` real NOT NULL,
	`ada_penanda` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `sampel_detik_kamera_waktu_idx` ON `sampel_detik` (`kamera_id`,`waktu`);--> statement-breakpoint
CREATE TABLE `sampel_menit` (
	`kamera_id` text NOT NULL,
	`waktu` integer NOT NULL,
	`sumber` text NOT NULL,
	`antrean_rata` real,
	`antrean_maks` real,
	`total_rata` real NOT NULL,
	`masuk` integer NOT NULL,
	`keluar` integer NOT NULL,
	`menunggu_rata` real NOT NULL,
	`jumlah_sampel` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sampel_menit_kamera_waktu_uq` ON `sampel_menit` (`kamera_id`,`waktu`);