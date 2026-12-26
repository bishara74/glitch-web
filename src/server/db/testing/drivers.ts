import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { Client } from "pg";
import { parseLocalDatabaseUrl } from "./local-address";

export interface QueryResult<Row> {
  rows: Row[];
  /** Rows returned, or rows changed by a write without `returning`. */
  count: number;
}

export interface Driver {
  query<Row>(sql: string, params?: unknown[]): Promise<QueryResult<Row>>;
  close(): Promise<void>;
}

const supabaseFolder = join(process.cwd(), "supabase");

export function readSeed(): Promise<string> {
  return readFile(join(supabaseFolder, "seed.sql"), "utf8");
}

const migrationsFolder = join(supabaseFolder, "migrations");

export function readMigration(name: string): Promise<string> {
  return readFile(join(migrationsFolder, name), "utf8");
}

async function readMigrations(last?: string): Promise<string[]> {
  const all = (await readdir(migrationsFolder)).filter((name) => name.endsWith(".sql")).sort();
  const names = last === undefined ? all : all.filter((name) => name <= last);
  return Promise.all(names.map(readMigration));
}

/** PGlite can't load these. The stand-in imitates what we use of them. */
export function withoutSupabaseExtensions(sql: string): string {
  return sql.replace(
    /^create extension if not exists (?:pg_cron|pg_net|supabase_vault) with schema \w+;$/gm,
    "",
  );
}

/** A new in-process Postgres with the stand-in, every migration (or those up to `last`) and the seed. */
export async function openPglite(last?: string): Promise<Driver> {
  // A migration that needs an extension: add it here, from "@electric-sql/pglite/contrib/...".
  const db = await PGlite.create({ extensions: { btree_gist } });
  const standIn = join(process.cwd(), "src/server/db/testing/supabase-stand-in.sql");
  await db.exec(await readFile(standIn, "utf8"));
  for (const migration of await readMigrations(last)) {
    await db.exec(withoutSupabaseExtensions(migration));
  }
  await db.exec(await readSeed());
  return {
    async query<Row>(sql: string, params?: unknown[]) {
      // Without parameters, `exec` also takes several statements, as `pg` does.
      const result = params
        ? await db.query<Row>(sql, params)
        : ((await db.exec(sql)) as unknown as { rows: Row[]; affectedRows?: number }[]).at(-1);
      const rows = result?.rows ?? [];
      return { rows, count: rows.length || (result?.affectedRows ?? 0) };
    },
    close: () => db.close(),
  };
}

/** The running local stack, which `supabase start` has already migrated and seeded. */
export async function openLocalStack(): Promise<Driver> {
  const client = new Client({
    ...parseLocalDatabaseUrl(process.env.SUPABASE_DB_URL),
    connectionTimeoutMillis: 10_000,
  });
  await client.connect();
  return {
    async query<Row>(sql: string, params?: unknown[]) {
      const result: unknown = await client.query(sql, params);
      const last = (Array.isArray(result) ? result.at(-1) : result) as {
        rows: Row[];
        rowCount: number | null;
      };
      return { rows: last.rows, count: last.rowCount ?? 0 };
    },
    close: () => client.end(),
  };
}
