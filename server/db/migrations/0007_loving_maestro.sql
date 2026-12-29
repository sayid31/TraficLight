ALTER TABLE `simpang` ADD `zona_waktu` text DEFAULT 'Asia/Jakarta' NOT NULL;--> statement-breakpoint
UPDATE `simpang` SET `zona_waktu` = 'Asia/Makassar' WHERE lower(`daerah`) LIKE '%denpasar%';
