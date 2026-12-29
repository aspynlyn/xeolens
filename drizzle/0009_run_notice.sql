ALTER TABLE "runs" ADD COLUMN "notified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "notify_error" text;