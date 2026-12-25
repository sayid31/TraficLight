CREATE TABLE `bayangan_keputusan` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`simpang_id` text NOT NULL,
	`waktu` integer NOT NULL,
	`detik_simulasi` integer NOT NULL,
	`mode` text NOT NULL,
	`jenis` text NOT NULL,
	`fase_prev` text NOT NULL,
	`fase_dipilih` text NOT NULL,
	`lama_hijau_s` real NOT NULL,
	`tekanan` text NOT NULL,
	`masukan` text NOT NULL,
	`alasan` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `bayangan_keputusan_simpang_waktu_idx` ON `bayangan_keputusan` (`simpang_id`,`waktu`);