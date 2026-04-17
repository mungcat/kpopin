import { pgTable, text, integer, bigint, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const chartsTable = pgTable("charts", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  artist: text("artist").notNull().default("Unknown"),
  bpm: integer("bpm").notNull().default(120),
  videoId: text("video_id"),
  noteCount: integer("note_count").notNull().default(0),
  keyMode: integer("key_mode").notNull().default(5),
  shareUrl: text("share_url").notNull(),
  publishedAt: bigint("published_at", { mode: "number" }).notNull(),
  likes: integer("likes").notNull().default(0),
  weeklyLikes: jsonb("weekly_likes").notNull().default({}),
  plays: integer("plays").notNull().default(0),
  weeklyPlays: jsonb("weekly_plays").notNull().default({}),
});

export const insertChartSchema = createInsertSchema(chartsTable).omit({ weeklyLikes: true }).extend({
  weeklyLikes: z.record(z.string(), z.number()).optional(),
});

export type InsertChart = z.infer<typeof insertChartSchema>;
export type Chart = typeof chartsTable.$inferSelect;
