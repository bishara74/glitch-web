// @vitest-environment node
import { generateTypescript, introspect, sortGeneratorMetadata } from "@supabase/postgrest-typegen";
import { format } from "prettier";
import { expect, it } from "vitest";
import { setUpTestDatabase } from "./testing/database";

const db = setUpTestDatabase();

// Supabase's own generator, the one behind `supabase gen types`, on the database our migrations make.
// It fails when a migration changed and the types did not. `pnpm db:types` writes them again.
it("types.gen.ts matches the migrations", async () => {
  const metadata = await introspect(
    { query: (sql) => db.admin<object>(sql) },
    { includedSchemas: ["public"] },
  );
  const code = await generateTypescript(sortGeneratorMetadata(metadata), {
    detectOneToOneRelationships: true,
    format: (raw) => format(raw, { parser: "typescript", printWidth: 100 }),
  });
  const header = "// Made by `pnpm db:types` from supabase/migrations. Do not edit.\n";
  await expect(header + code).toMatchFileSnapshot("./types.gen.ts");
}, 20_000);
