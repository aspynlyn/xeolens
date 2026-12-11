CREATE TABLE "sites" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "sites_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"url" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- 손으로 고친 부분: 기존 행을 첫 사이트에 붙인 뒤 NOT NULL 로 바꾼다.
-- 첫 사이트 이름·주소는 켜진 자사 브랜드에서 가져오고, 없으면 기본 이름으로 둔다(새 설치도 사이트 하나로 시작).
INSERT INTO "sites" ("name", "url")
SELECT
  coalesce((SELECT b.name FROM brands b WHERE b.is_own AND b.active ORDER BY b.id LIMIT 1), '기본 사이트'),
  (SELECT 'https://' || b.domains[1] FROM brands b WHERE b.is_own AND b.active AND cardinality(b.domains) > 0 ORDER BY b.id LIMIT 1);
--> statement-breakpoint
ALTER TABLE "brands" ADD COLUMN "site_id" integer;--> statement-breakpoint
ALTER TABLE "prompts" ADD COLUMN "site_id" integer;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "site_id" integer;--> statement-breakpoint
ALTER TABLE "site_audits" ADD COLUMN "site_id" integer;--> statement-breakpoint
UPDATE "brands" SET "site_id" = (SELECT min(id) FROM sites);--> statement-breakpoint
UPDATE "prompts" SET "site_id" = (SELECT min(id) FROM sites);--> statement-breakpoint
UPDATE "site_audits" SET "site_id" = (SELECT min(id) FROM sites);--> statement-breakpoint
ALTER TABLE "brands" ALTER COLUMN "site_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "prompts" ALTER COLUMN "site_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "site_audits" ALTER COLUMN "site_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "brands" ADD CONSTRAINT "brands_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompts" ADD CONSTRAINT "prompts_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_audits" ADD CONSTRAINT "site_audits_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prompts_site_idx" ON "prompts" USING btree ("site_id");