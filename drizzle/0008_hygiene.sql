CREATE TABLE "hygiene_exceptions" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "hygiene_exceptions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"site_id" integer NOT NULL,
	"rule" text NOT NULL,
	"path" text NOT NULL,
	"reason" text NOT NULL,
	"until" date,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hygiene_findings" (
	"audit_id" integer NOT NULL,
	"rule" text NOT NULL,
	"scope" text NOT NULL,
	"template" text NOT NULL,
	"state" text NOT NULL,
	"detail" text,
	CONSTRAINT "hygiene_findings_audit_id_rule_scope_pk" PRIMARY KEY("audit_id","rule","scope"),
	CONSTRAINT "hygiene_findings_state_check" CHECK (state in ('new', 'open', 'carried', 'resolved', 'suppressed', 'newly_suppressed'))
);
--> statement-breakpoint
CREATE TABLE "hygiene_pages" (
	"audit_id" integer NOT NULL,
	"path" text NOT NULL,
	"url" text NOT NULL,
	"pass" integer NOT NULL,
	"lastmod" text,
	"status_code" integer,
	"redirect_url" text,
	"error" text,
	"skipped_by_robots" boolean DEFAULT false NOT NULL,
	"facts" jsonb,
	CONSTRAINT "hygiene_pages_audit_id_path_pk" PRIMARY KEY("audit_id","path")
);
--> statement-breakpoint
CREATE TABLE "hygiene_runs" (
	"audit_id" integer PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"error" text,
	"base" text,
	"home_path" text,
	"baseline_audit_id" integer,
	"rules_version" integer DEFAULT 0 NOT NULL,
	"crawl" jsonb,
	"summary" jsonb,
	"notified_at" timestamp with time zone,
	"notify_error" text,
	CONSTRAINT "hygiene_runs_status_check" CHECK (status in ('running', 'ok', 'partial', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "sites" ADD COLUMN "lang" text;--> statement-breakpoint
ALTER TABLE "hygiene_exceptions" ADD CONSTRAINT "hygiene_exceptions_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hygiene_findings" ADD CONSTRAINT "hygiene_findings_audit_id_site_audits_id_fk" FOREIGN KEY ("audit_id") REFERENCES "public"."site_audits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hygiene_pages" ADD CONSTRAINT "hygiene_pages_audit_id_site_audits_id_fk" FOREIGN KEY ("audit_id") REFERENCES "public"."site_audits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hygiene_runs" ADD CONSTRAINT "hygiene_runs_audit_id_site_audits_id_fk" FOREIGN KEY ("audit_id") REFERENCES "public"."site_audits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hygiene_runs" ADD CONSTRAINT "hygiene_runs_baseline_audit_id_site_audits_id_fk" FOREIGN KEY ("baseline_audit_id") REFERENCES "public"."site_audits"("id") ON DELETE no action ON UPDATE no action;