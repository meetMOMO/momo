ALTER TABLE "facts" DROP CONSTRAINT "facts_user_id_source_no_fact_key_unique";--> statement-breakpoint
ALTER TABLE "facts" ADD COLUMN "item" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "facts" ADD CONSTRAINT "facts_user_id_source_no_fact_key_item_unique" UNIQUE("user_id","source_no","fact_key","item");--> statement-breakpoint
-- Each existing interest becomes its own item. A superseded one keeps its end time, so it stays historical.
-- Revoked or unconfirmed rows have no value and keep no label.
UPDATE facts SET item=value WHERE fact_key='preference' AND value IS NOT NULL;
