import {
  customType, pgTable, real, pgEnum, text, boolean, timestamp, integer, bigint, primaryKey, uniqueIndex, index,
} from "drizzle-orm/pg-core";
import { createId } from "../lib/ids";

export const collectionType = pgEnum("collection_type", ["GALLERY", "ALBUM"]);
export const mediaKind = pgEnum("media_kind", ["IMAGE", "HEIC", "RAW", "VIDEO"]);

const id = () => text("id").primaryKey().$defaultFn(createId);
const now = (name: string) => timestamp(name, { withTimezone: true }).notNull().defaultNow();

export const ALL_FORMATS = ["original", "original_raw", "jpeg", "png", "webp"] as const;

export const collections = pgTable("collections", {
  id: id(),
  type: collectionType("type").notNull(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  driveFolderId: text("drive_folder_id").notNull(),
  // client gallery settings
  passwordHash: text("password_hash"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  downloadsEnabled: boolean("downloads_enabled").notNull().default(true),
  allowedFormats: text("allowed_formats").array().notNull().default([...ALL_FORMATS]),
  starsEnabled: boolean("stars_enabled").notNull().default(true),
  commentsEnabled: boolean("comments_enabled").notNull().default(true),
  /** What clients see first: auto (follow device), light or dark. They can still switch. */
  theme: text("theme").notNull().default("auto"),
  // portfolio album settings
  sortOrder: integer("sort_order").notNull().default(0),
  coverItemId: text("cover_item_id"),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  syncError: text("sync_error"),
  createdAt: now("created_at"),
});

export const mediaItems = pgTable("media_items", {
  id: id(),
  collectionId: text("collection_id").notNull().references(() => collections.id, { onDelete: "cascade" }),
  itemKey: text("item_key").notNull(), // section/basename#group, stable across syncs
  section: text("section").notNull(),
  baseName: text("base_name").notNull(),
  kind: mediaKind("kind").notNull(),
  driveFileId: text("drive_file_id").notNull(),
  fileName: text("file_name").notNull(),
  mimeType: text("mime_type").notNull(),
  size: bigint("size", { mode: "number" }).notNull(),
  modifiedTime: text("modified_time").notNull(),
  rawDriveFileId: text("raw_drive_file_id"),
  rawFileName: text("raw_file_name"),
  rawSize: bigint("raw_size", { mode: "number" }),
  width: integer("width"),
  height: integer("height"),
  thumbKey: text("thumb_key"),
  previewKey: text("preview_key"),
  thumbFor: text("thumb_for"),
  thumbError: text("thumb_error"),
  /** modifiedTime this photo was last scanned for faces (null = not scanned). */
  facesScannedFor: text("faces_scanned_for"),
  /** Capture time from Drive (EXIF), e.g. "2024:05:01 14:03:22". Used to tell events apart. */
  takenAt: text("taken_at"),
  removedAt: timestamp("removed_at", { withTimezone: true }),
  createdAt: now("created_at"),
}, (t) => [
  uniqueIndex("media_items_key").on(t.collectionId, t.itemKey),
  index("media_items_order").on(t.collectionId, t.section, t.fileName),
]);

export const visitors = pgTable("visitors", {
  id: id(),
  collectionId: text("collection_id").notNull().references(() => collections.id, { onDelete: "cascade" }),
  // Clients are anonymous (one row per browser); name is asked for on their first comment.
  email: text("email"),
  name: text("name"),
  /** The share link they first arrived through, shown in admin as "via <folder> link". */
  viaFolderId: text("via_folder_id"),
  createdAt: now("created_at"),
  lastSeenAt: now("last_seen_at"),
}, (t) => [uniqueIndex("visitors_email").on(t.collectionId, t.email)]);

export const stars = pgTable("stars", {
  visitorId: text("visitor_id").notNull().references(() => visitors.id, { onDelete: "cascade" }),
  itemId: text("item_id").notNull().references(() => mediaItems.id, { onDelete: "cascade" }),
  createdAt: now("created_at"),
}, (t) => [primaryKey({ columns: [t.visitorId, t.itemId] })]);

export const comments = pgTable("comments", {
  id: id(),
  itemId: text("item_id").notNull().references(() => mediaItems.id, { onDelete: "cascade" }),
  visitorId: text("visitor_id").references(() => visitors.id, { onDelete: "set null" }),
  isAdmin: boolean("is_admin").notNull().default(false),
  body: text("body").notNull(),
  readByAdmin: boolean("read_by_admin").notNull().default(false),
  createdAt: now("created_at"),
  editedAt: timestamp("edited_at", { withTimezone: true }),
}, (t) => [index("comments_item").on(t.itemId)]);

export const downloadLogs = pgTable("download_logs", {
  id: id(),
  collectionId: text("collection_id").notNull().references(() => collections.id, { onDelete: "cascade" }),
  visitorId: text("visitor_id").references(() => visitors.id, { onDelete: "set null" }),
  itemIds: text("item_ids").array().notNull(),
  format: text("format").notNull(),
  size: text("size").notNull(),
  mode: text("mode").notNull(), // single | zip | job
  createdAt: now("created_at"),
});

export const downloadJobs = pgTable("download_jobs", {
  id: id(),
  collectionId: text("collection_id").notNull().references(() => collections.id, { onDelete: "cascade" }),
  visitorId: text("visitor_id"),
  itemIds: text("item_ids").array().notNull(),
  format: text("format").notNull(),
  size: text("size").notNull(),
  status: text("status").notNull().default("queued"), // queued | running | done | failed
  progress: integer("progress").notNull().default(0),
  total: integer("total").notNull().default(0),
  storageKey: text("storage_key"),
  fileName: text("file_name"),
  error: text("error"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  createdAt: now("created_at"),
});

export const loginAttempts = pgTable("login_attempts", {
  id: id(),
  ip: text("ip").notNull(),
  collectionId: text("collection_id").notNull(),
  createdAt: now("created_at"),
}, (t) => [index("login_attempts_lookup").on(t.ip, t.collectionId, t.createdAt)]);

/**
 * Folders: named lists inside one gallery that point at its photos.
 * Nothing is copied: a photo can be in many folders (like Drive shortcuts, but in the database).
 */
export const folders = pgTable("folders", {
  id: id(),
  collectionId: text("collection_id").notNull().references(() => collections.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  visibleToClient: boolean("visible_to_client").notNull().default(false),
  /** manual | person | oneoffs */
  kind: text("kind").notNull().default("manual"),
  /** Random token for the share link /f/<token>; null = link off. */
  shareToken: text("share_token").unique(),
  sharePasswordHash: text("share_password_hash"),
  createdAt: now("created_at"),
}, (t) => [uniqueIndex("folders_name").on(t.collectionId, t.name)]);

export const folderItems = pgTable("folder_items", {
  folderId: text("folder_id").notNull().references(() => folders.id, { onDelete: "cascade" }),
  itemId: text("item_id").notNull().references(() => mediaItems.id, { onDelete: "cascade" }),
  addedAt: now("added_at"),
}, (t) => [primaryKey({ columns: [t.folderId, t.itemId] }), index("folder_items_item").on(t.itemId)]);

/**
 * People found by "Group by person". A person is a cluster of faces; once named
 * and turned into a folder, it stays linked to that folder.
 */
export const people = pgTable("people", {
  id: id(),
  collectionId: text("collection_id").notNull().references(() => collections.id, { onDelete: "cascade" }),
  name: text("name"),
  skipped: boolean("skipped").notNull().default(false),
  folderId: text("folder_id").references(() => folders.id, { onDelete: "set null" }),
  createdAt: now("created_at"),
});

/** One detected face: where it is in the photo, and its fingerprint (128 numbers). Never shown to clients. */
export const faces = pgTable("faces", {
  id: id(),
  collectionId: text("collection_id").notNull().references(() => collections.id, { onDelete: "cascade" }),
  itemId: text("item_id").notNull().references(() => mediaItems.id, { onDelete: "cascade" }),
  personId: text("person_id").references(() => people.id, { onDelete: "set null" }),
  /** Position as fractions of the preview (0–1). */
  x: real("x").notNull(), y: real("y").notNull(), w: real("w").notNull(), h: real("h").notNull(),
  score: real("score").notNull(),
  descriptor: real("descriptor").array().notNull(),
  /** Outfit colour shares under the face (24 buckets summing to 1); null if not measured. */
  outfit: real("outfit").array(),
  /** Joined its person because the outfit matched (shown as 👕 in review). */
  viaOutfit: boolean("via_outfit").notNull().default(false),
  /** Set when you moved this face out of a person by hand, so regrouping leaves it alone. */
  pinned: boolean("pinned").notNull().default(false),
  createdAt: now("created_at"),
}, (t) => [index("faces_collection").on(t.collectionId), index("faces_item").on(t.itemId), index("faces_person").on(t.personId)]);

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/** Thumbnails/previews when STORAGE_DRIVER=db (free hosting with no separate file storage). */
export const blobs = pgTable("blobs", {
  key: text("key").primaryKey(),
  contentType: text("content_type").notNull(),
  size: integer("size").notNull(),
  data: bytea("data").notNull(),
  createdAt: now("created_at"),
});

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export type Collection = typeof collections.$inferSelect;
export type MediaItem = typeof mediaItems.$inferSelect;
export type Visitor = typeof visitors.$inferSelect;
export type Comment = typeof comments.$inferSelect;
export type DownloadJob = typeof downloadJobs.$inferSelect;
export type Folder = typeof folders.$inferSelect;
export type Person = typeof people.$inferSelect;
export type Face = typeof faces.$inferSelect;
