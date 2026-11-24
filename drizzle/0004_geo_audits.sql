CREATE TABLE "audit_findings" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "audit_findings_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"audit_id" integer NOT NULL,
	"page_id" integer,
	"host" text NOT NULL,
	"check" text NOT NULL,
	"result" text NOT NULL,
	"detail" jsonb,
	CONSTRAINT "audit_findings_result_check" CHECK (result in ('pass', 'warn', 'fail', 'info'))
);
--> statement-breakpoint
CREATE TABLE "audit_pages" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "audit_pages_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"audit_id" integer NOT NULL,
	"url" text NOT NULL,
	"final_url" text,
	"status_code" integer,
	"error" text,
	"facts" jsonb,
	"cited" boolean DEFAULT false NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "audit_pages_url_unique" UNIQUE("audit_id","url")
);
--> statement-breakpoint
CREATE TABLE "site_audits" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "site_audits_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"trigger" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"error" text,
	"rules_version" integer DEFAULT 0 NOT NULL,
	"site_facts" jsonb,
	"planned_pages" integer DEFAULT 0 NOT NULL,
	"done_pages" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "site_audits_trigger_check" CHECK (trigger in ('schedule', 'manual')),
	CONSTRAINT "site_audits_status_check" CHECK (status in ('queued', 'running', 'ok', 'partial', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "audit_findings" ADD CONSTRAINT "audit_findings_audit_id_site_audits_id_fk" FOREIGN KEY ("audit_id") REFERENCES "public"."site_audits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_findings" ADD CONSTRAINT "audit_findings_page_id_audit_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."audit_pages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_pages" ADD CONSTRAINT "audit_pages_audit_id_site_audits_id_fk" FOREIGN KEY ("audit_id") REFERENCES "public"."site_audits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_findings_audit_idx" ON "audit_findings" USING btree ("audit_id","check");