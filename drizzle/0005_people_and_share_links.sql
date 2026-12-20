CREATE TABLE "faces" (
	"id" text PRIMARY KEY NOT NULL,
	"collection_id" text NOT NULL,
	"item_id" text NOT NULL,
	"person_id" text,
	"x" real NOT NULL,
	"y" real NOT NULL,
	"w" real NOT NULL,
	"h" real NOT NULL,
	"score" real NOT NULL,
	"descriptor" real[] NOT NULL,
	"pinned" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "people" (
	"id" text PRIMARY KEY NOT NULL,
	"collection_id" text NOT NULL,
	"name" text,
	"skipped" boolean DEFAULT false NOT NULL,
	"folder_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "folders" ADD COLUMN "kind" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "folders" ADD COLUMN "share_token" text;--> statement-breakpoint
ALTER TABLE "folders" ADD COLUMN "share_password_hash" text;--> statement-breakpoint
ALTER TABLE "media_items" ADD COLUMN "faces_scanned_for" text;--> statement-breakpoint
ALTER TABLE "visitors" ADD COLUMN "via_folder_id" text;--> statement-breakpoint
ALTER TABLE "faces" ADD CONSTRAINT "faces_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "faces" ADD CONSTRAINT "faces_item_id_media_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."media_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "faces" ADD CONSTRAINT "faces_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_collection_id_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_folder_id_folders_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."folders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "faces_collection" ON "faces" USING btree ("collection_id");--> statement-breakpoint
CREATE INDEX "faces_item" ON "faces" USING btree ("item_id");--> statement-breakpoint
CREATE INDEX "faces_person" ON "faces" USING btree ("person_id");--> statement-breakpoint
ALTER TABLE "folders" ADD CONSTRAINT "folders_share_token_unique" UNIQUE("share_token");