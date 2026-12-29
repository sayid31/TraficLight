CREATE TABLE `cctv` (
	`id` text PRIMARY KEY NOT NULL,
	`nama` text NOT NULL,
	`lokasi` text DEFAULT '' NOT NULL,
	`kelompok` text DEFAULT '' NOT NULL,
	`format` text DEFAULT '' NOT NULL,
	`keterangan` text DEFAULT '' NOT NULL,
	`url` text DEFAULT '' NOT NULL,
	`referer` text,
	`origin` text,
	`user_agent` text,
	`referer_otomatis` integer DEFAULT false NOT NULL,
	`aktif` integer DEFAULT true NOT NULL,
	`asal_impor` text DEFAULT 'ui' NOT NULL,
	`dijaga` integer DEFAULT false NOT NULL,
	`dibuat_oleh` text,
	`dibuat_pada` integer NOT NULL,
	`diubah_pada` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `cctv_meta` (
	`kunci` text PRIMARY KEY NOT NULL,
	`nilai` text NOT NULL
);
--> statement-breakpoint
INSERT OR IGNORE INTO `cctv` (`id`, `nama`, `lokasi`, `url`, `aktif`, `asal_impor`, `dijaga`, `dibuat_oleh`, `dibuat_pada`, `diubah_pada`)
SELECT `id`, `nama`, `lokasi`, `url`, `aktif`, 'ui', 1, `dibuat_oleh`, `dibuat_pada`, `dibuat_pada` FROM `cctv_tambahan`;
--> statement-breakpoint
UPDATE `cctv` SET `referer` = 'https://atcs.denpasarkota.go.id', `origin` = 'https://atcs.denpasarkota.go.id' WHERE `id` LIKE 'denpasar-atcs-%' AND `referer` IS NULL;
