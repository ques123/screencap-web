CREATE TABLE `screencap_archived_videos` (
	`videoId` varchar(15) NOT NULL,
	`ownerId` varchar(15) NOT NULL,
	`title` varchar(255),
	`recordedAt` timestamp NOT NULL,
	`snapshot` json NOT NULL,
	`state` varchar(16) NOT NULL,
	`archivedAt` timestamp NOT NULL DEFAULT (now()),
	`restoredAt` timestamp,
	`lastAttemptNoticeAt` timestamp,
	`attemptCount` int NOT NULL DEFAULT 0,
	CONSTRAINT `screencap_archived_videos_videoId` PRIMARY KEY(`videoId`)
);
--> statement-breakpoint
CREATE TABLE `screencap_expiry_warnings` (
	`videoId` varchar(15) NOT NULL,
	`userId` varchar(15) NOT NULL,
	`warnedAt` timestamp NOT NULL DEFAULT (now()),
	`emailed` boolean NOT NULL DEFAULT false,
	CONSTRAINT `screencap_expiry_warnings_videoId` PRIMARY KEY(`videoId`)
);
--> statement-breakpoint
CREATE TABLE `screencap_subscriptions` (
	`userId` varchar(15) NOT NULL,
	`stripeCustomerId` varchar(255),
	`stripeSubscriptionId` varchar(255),
	`status` varchar(32),
	`priceId` varchar(255),
	`currentPeriodEnd` timestamp,
	`cancelAtPeriodEnd` boolean NOT NULL DEFAULT false,
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `screencap_subscriptions_userId` PRIMARY KEY(`userId`)
);
--> statement-breakpoint
ALTER TABLE `screencap_user_admin` ADD `proOverride` varchar(8);--> statement-breakpoint
CREATE INDEX `owner_state_idx` ON `screencap_archived_videos` (`ownerId`,`state`);--> statement-breakpoint
CREATE INDEX `user_idx` ON `screencap_expiry_warnings` (`userId`);--> statement-breakpoint
CREATE INDEX `stripe_customer_idx` ON `screencap_subscriptions` (`stripeCustomerId`);--> statement-breakpoint
CREATE INDEX `stripe_subscription_idx` ON `screencap_subscriptions` (`stripeSubscriptionId`);