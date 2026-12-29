CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	`impersonated_by` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer NOT NULL,
	`image` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`role` text,
	`banned` integer DEFAULT false,
	`ban_reason` text,
	`ban_expires` integer,
	`is_anonymous` integer DEFAULT false
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);--> statement-breakpoint
CREATE INDEX `user_is_anonymous_created_at_idx` ON `user` (`is_anonymous`,`created_at`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer,
	`updated_at` integer
);
--> statement-breakpoint
CREATE TABLE `app_setting` (
	`id` text PRIMARY KEY DEFAULT 'singleton' NOT NULL,
	`email_auth_enabled` integer DEFAULT false NOT NULL,
	`signup_enabled` integer DEFAULT true NOT NULL,
	`rate_limit_enabled` integer DEFAULT true NOT NULL,
	`rate_limit_max` integer,
	`rate_limit_window_ms` integer,
	`rate_limit_exclude_prefixes` text,
	`retention_visit_days` integer,
	`retention_login_days` integer,
	`retention_rate_limit_days` integer,
	`retention_audit_days` integer,
	`retention_api_usage_days` integer,
	`retention_last_run_at` integer,
	`retention_last_result` text,
	`maintenance_enabled` integer DEFAULT false NOT NULL,
	`maintenance_message` text,
	`maintenance_allow_roles` text,
	`feature_flags` text,
	`app_name` text,
	`app_tagline` text,
	`support_url` text,
	`demo_enabled` integer DEFAULT false NOT NULL,
	`demo_ttl_hours` integer,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `izin_masuk` (
	`email` text PRIMARY KEY NOT NULL,
	`peran` text DEFAULT 'user' NOT NULL,
	`catatan` text,
	`dibuat_oleh` text,
	`dibuat_pada` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `post` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`content` text,
	`author_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`author_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_id` text,
	`actor_email` text,
	`action` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text,
	`summary` text NOT NULL,
	`meta` text,
	`ip` text,
	`user_agent` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `audit_log_created_at_idx` ON `audit_log` (`created_at`);--> statement-breakpoint
CREATE INDEX `audit_log_actor_id_idx` ON `audit_log` (`actor_id`);--> statement-breakpoint
CREATE INDEX `audit_log_action_idx` ON `audit_log` (`action`);--> statement-breakpoint
CREATE TABLE `login_log` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`ip` text,
	`user_agent` text,
	`method` text,
	`country` text,
	`region` text,
	`city` text,
	`browser` text,
	`browser_version` text,
	`os` text,
	`os_version` text,
	`device_type` text,
	`language` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `login_log_user_id_idx` ON `login_log` (`user_id`);--> statement-breakpoint
CREATE INDEX `login_log_created_at_idx` ON `login_log` (`created_at`);--> statement-breakpoint
CREATE TABLE `rate_limit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`ip` text,
	`path` text NOT NULL,
	`method` text,
	`user_agent` text,
	`country` text,
	`region` text,
	`city` text,
	`browser` text,
	`browser_version` text,
	`os` text,
	`os_version` text,
	`device_type` text,
	`language` text,
	`user_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `rate_limit_log_created_at_idx` ON `rate_limit_log` (`created_at`);--> statement-breakpoint
CREATE INDEX `rate_limit_log_ip_idx` ON `rate_limit_log` (`ip`);--> statement-breakpoint
CREATE TABLE `visit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`ip` text,
	`path` text NOT NULL,
	`user_agent` text,
	`is_bot` integer DEFAULT false NOT NULL,
	`bot_kind` text,
	`user_id` text,
	`referer` text,
	`country` text,
	`region` text,
	`city` text,
	`browser` text,
	`browser_version` text,
	`os` text,
	`os_version` text,
	`device_type` text,
	`language` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `visit_log_created_at_idx` ON `visit_log` (`created_at`);--> statement-breakpoint
CREATE INDEX `visit_log_ip_idx` ON `visit_log` (`ip`);--> statement-breakpoint
CREATE INDEX `visit_log_country_idx` ON `visit_log` (`country`);--> statement-breakpoint
CREATE TABLE `api_key_usage` (
	`id` text PRIMARY KEY NOT NULL,
	`key_id` text NOT NULL,
	`method` text NOT NULL,
	`path` text NOT NULL,
	`status` integer NOT NULL,
	`ip` text,
	`country` text,
	`user_agent` text,
	`duration_ms` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`key_id`) REFERENCES `apikey`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `api_key_usage_key_id_created_at_idx` ON `api_key_usage` (`key_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `api_key_usage_created_at_idx` ON `api_key_usage` (`created_at`);--> statement-breakpoint
CREATE TABLE `api_key_usage_daily` (
	`key_id` text NOT NULL,
	`day` text NOT NULL,
	`method` text NOT NULL,
	`path` text NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	`errors` integer DEFAULT 0 NOT NULL,
	`duration_sum_ms` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`key_id`, `day`, `method`, `path`),
	FOREIGN KEY (`key_id`) REFERENCES `apikey`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `api_key_usage_daily_key_id_day_idx` ON `api_key_usage_daily` (`key_id`,`day`);--> statement-breakpoint
CREATE INDEX `api_key_usage_daily_day_idx` ON `api_key_usage_daily` (`day`);--> statement-breakpoint
CREATE TABLE `apikey` (
	`id` text PRIMARY KEY NOT NULL,
	`config_id` text DEFAULT 'default' NOT NULL,
	`name` text,
	`start` text,
	`prefix` text,
	`key` text NOT NULL,
	`reference_id` text NOT NULL,
	`refill_interval` integer,
	`refill_amount` integer,
	`last_refill_at` integer,
	`enabled` integer DEFAULT true,
	`rate_limit_enabled` integer DEFAULT true,
	`rate_limit_time_window` integer DEFAULT 86400000,
	`rate_limit_max` integer DEFAULT 10,
	`request_count` integer DEFAULT 0,
	`remaining` integer,
	`last_request` integer,
	`expires_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`permissions` text,
	`metadata` text,
	`rotated_from_id` text,
	`allowed_ips` text,
	`note` text,
	`last_ip` text,
	`last_country` text,
	`revoked_at` integer,
	FOREIGN KEY (`reference_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `apikey_reference_id_idx` ON `apikey` (`reference_id`);--> statement-breakpoint
CREATE INDEX `apikey_key_idx` ON `apikey` (`key`);--> statement-breakpoint
CREATE INDEX `apikey_expires_at_idx` ON `apikey` (`expires_at`);