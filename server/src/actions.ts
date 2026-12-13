import {
defineAction,
z,
type ActionsModule,
} from "@hatch/space-sdk";
import { eq } from "drizzle-orm";
import * as schema from "./schema";

const saveState = z.object({
  bench: z.string().max(40),
  buttons: z.number().int().min(0).max(99999),
  maxMasks: z.number().int().min(3).max(9),
  abilities: z.array(z.string().max(40)).max(12),
  charmsOwned: z.array(z.string().max(40)).max(12),
  charmsEquipped: z.array(z.string().max(40)).max(4),
  pickups: z.array(z.string().max(60)).max(200),
  explored: z.array(z.string().max(20)).max(600),
  benchesFound: z.array(z.string().max(40)).max(20),
  bossDefeated: z.boolean(),
  deaths: z.number().int().min(0).max(99999),
  playSeconds: z.number().int().min(0).max(9999999),
});

export const Actions = {
  getSave: defineAction({
    description: "Loads the saved game progress for Fio e Agulha, or null if there is no save yet.",
    request: z.object({}),
    response: z.object({
      save: saveState.nullable(),
      updatedAt: z.string().nullable(),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.saves)
        .where(eq(schema.saves.id, 1))
        .limit(1);
      const row = rows[0];
      if (!row) return { save: null, updatedAt: null };
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(row.data);
      } catch {
        parsed = null;
      }
      const check = saveState.safeParse(parsed);
      return {
        save: check.success ? check.data : null,
        updatedAt: row.updatedAt.toISOString(),
      };
    },
  }),

  putSave: defineAction({
    description: "Stores the current game progress for Fio e Agulha (bench, abilities, charms, map, boss).",
    request: z.object({ save: saveState }),
    response: z.object({ ok: z.boolean(), updatedAt: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const data = JSON.stringify(args.save);
      await db
        .insert(schema.saves)
        .values({ id: 1, data, updatedAt: now })
        .onConflictDoUpdate({
          target: schema.saves.id,
          set: { data, updatedAt: now },
        });
      return { ok: true, updatedAt: now.toISOString() };
    },
  }),

  resetSave: defineAction({
    description: "Erases the saved game progress for Fio e Agulha so a new game can start.",
    request: z.object({}),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      await db.delete(schema.saves).where(eq(schema.saves.id, 1));
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
