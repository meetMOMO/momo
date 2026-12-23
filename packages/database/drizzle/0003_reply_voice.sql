ALTER TABLE "turns" ADD COLUMN "reply_tone" text;--> statement-breakpoint
ALTER TABLE "turns" ADD COLUMN "speech_version" integer;--> statement-breakpoint
ALTER TABLE "turns" ADD CONSTRAINT "valid_reply_tone" CHECK ("turns"."reply_tone" in ('warm','bright','gentle'));
--> statement-breakpoint
-- Revoked, expired and non-ordinary turns must leave no expression or playback grant behind.
CREATE FUNCTION clear_turn_voice() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 NEW.reply_tone := null;
 NEW.speech_version := null;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER clear_removed_voice BEFORE UPDATE ON turns FOR EACH ROW
 WHEN ((NEW.state IN ('removed','cancelled') OR NEW.kind <> 'normal')
   AND (NEW.reply_tone IS NOT NULL OR NEW.speech_version IS NOT NULL))
 EXECUTE FUNCTION clear_turn_voice();
