ALTER TABLE "memory_items" DROP CONSTRAINT "memory_kind";--> statement-breakpoint
ALTER TABLE "memory_items" DROP CONSTRAINT "memory_state";--> statement-breakpoint
ALTER TABLE "memory_items" ADD CONSTRAINT "memory_note" CHECK ("memory_items"."kind" <> 'note' or char_length("memory_items"."value") between 1 and 100);--> statement-breakpoint
ALTER TABLE "memory_items" ADD CONSTRAINT "memory_kind" CHECK ("memory_items"."kind" in ('fact','event','habit','person','trait','told','note'));--> statement-breakpoint
ALTER TABLE "memory_items" ADD CONSTRAINT "memory_state" CHECK (("memory_items"."kind" = 'fact' and "memory_items"."state" in ('pending','confirmed','blocked','ended') and "memory_items"."valid_from" is not null) or ("memory_items"."kind" not in ('fact','note') and "memory_items"."state" in ('proposed','confirmed','rejected','withdrawn','ended','superseded','blocked')) or ("memory_items"."kind" in ('trait','told') and "memory_items"."state" = 'collecting') or ("memory_items"."kind" = 'note' and "memory_items"."state" = 'kept'));--> statement-breakpoint
-- Staff with a reason and a password see what the user asked to have remembered, like every other saved thing (MOMO-US-503).
CREATE OR REPLACE FUNCTION admin.chat_memory(token text,view uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE account text:=admin.chat_account(token,view);
BEGIN
 RETURN jsonb_build_object('enabled',(SELECT a.memory FROM public.accounts a WHERE a.user_id=account),
  'items',(SELECT coalesce(jsonb_agg(jsonb_build_object('kind',m.kind,'key',m.key,'value',m.value,'proposal',m.proposal,
    'state',CASE WHEN m.state IN ('confirmed','kept') THEN 'confirmed' ELSE 'pending' END,'source',m.source_no,'at',m.created_at,'until',m.valid_until) ORDER BY m.kind,m.source_no,m.id),'[]'::jsonb)
   FROM public.memory_items m WHERE m.user_id=account AND m.state IN ('confirmed','kept','pending','proposed','collecting') AND coalesce(m.value,m.proposal::text) IS NOT NULL),
  'people',(SELECT coalesce(jsonb_agg(jsonb_build_object('name',p.name,'relation',p.relation,'aliases',p.aliases,'profile',p.profile) ORDER BY p.created_at,p.id),'[]'::jsonb)
   FROM public.manual_people p WHERE p.user_id=account AND p.state='confirmed'));
END $$;
