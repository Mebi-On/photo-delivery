ALTER TABLE "faces" ADD COLUMN "outfit" real[];--> statement-breakpoint
ALTER TABLE "faces" ADD COLUMN "via_outfit" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "media_items" ADD COLUMN "taken_at" text;