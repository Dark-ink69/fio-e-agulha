import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/** Single-row game save for Fio e Agulha. `data` is the JSON save state. */
export const saves = sqliteTable("saves", {
  id: integer("id").primaryKey(),
  data: text("data").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
