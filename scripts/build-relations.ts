import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import { paged, readWithRetry, type publicClient } from "./supabase-admin";
import type { PublicRelation } from "./public-details";

const manifestSchema = z.record(z.uuid(), z.string().regex(/^[0-9a-f]{64}$/));
const cacheSchema = z.array(
  z.object({
    shop_id: z.uuid(),
    brand_id: z.uuid(),
    status: z.enum(["available", "unavailable"]),
    last_seen_at: z.iso.date().nullable(),
    updated_at: z.string(),
  }),
);

// Keep rows in the DB's id order within each shop. Do not round timestamps
// through Date: the manifest includes PostgreSQL's full fractional precision.
export function relationFingerprint(rows: PublicRelation[]) {
  const text = rows
    .map((row) =>
      [
        row.brand_id,
        row.status,
        row.last_seen_at,
        JSON.stringify(row.updated_at),
      ].join("|"),
    )
    .join("\n");
  return createHash("sha256").update(text).digest("hex");
}

function groupRows(rows: PublicRelation[]) {
  const groups = new Map<string, PublicRelation[]>();
  for (const row of rows) {
    const group = groups.get(row.shop_id);
    if (group) group.push(row);
    else groups.set(row.shop_id, [row]);
  }
  return groups;
}

async function readCache(file: string) {
  try {
    return cacheSchema.parse(JSON.parse(await readFile(file, "utf8")));
  } catch {
    // A clean build, an evicted cache and a corrupt file are all cache misses.
    return [];
  }
}

async function saveCache(file: string, rows: PublicRelation[]) {
  const temporary = file + "." + randomUUID();
  await mkdir(dirname(file), { recursive: true });
  await writeFile(temporary, JSON.stringify(rows));
  await rename(temporary, file);
}

export async function loadBuildRelations(
  db: ReturnType<typeof publicClient>,
  cacheFile = join(process.cwd(), ".next/cache/saketan/shop-brands-v1.json"),
) {
  const fetchRows = (ids?: string[]) =>
    paged<PublicRelation>((from, to) => {
      const query = db
        .from("shop_brands")
        .select("shop_id,brand_id,status,last_seen_at,updated_at")
        .eq("is_active", true)
        .in("status", ["available", "unavailable"]);
      if (ids) query.in("shop_id", ids);
      return query.order("id").range(from, to);
    });

  let cached = groupRows(await readCache(cacheFile));
  const fetched = new Set<string>();
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await readWithRetry(() =>
      db.rpc("shop_brand_build_manifest"),
    );
    if (error) {
      // Allow deploying the build code before the read-only RPC migration.
      if (error.code !== "PGRST202") throw new Error(error.message);
      console.warn("取扱銘柄の差分取得用RPCが未適用のため全件取得します。");
      const rows = await fetchRows();
      await saveCache(cacheFile, rows);
      return rows;
    }
    const manifest = manifestSchema.parse(data);
    const ids = Object.keys(manifest).sort();
    // Only current manifest keys survive, even if the last row was deleted.
    const current = new Map<string, PublicRelation[]>();
    const changed: string[] = [];
    for (const id of ids) {
      const rows = cached.get(id);
      if (rows && relationFingerprint(rows) === manifest[id])
        current.set(id, rows);
      else changed.push(id);
    }
    const needsSave =
      changed.length > 0 || cached.size !== ids.length || attempt > 0;
    for (const id of changed) fetched.add(id);
    if (!current.size && changed.length) {
      cached = groupRows(await fetchRows());
    } else {
      // Keep PostgREST URLs short even when many shops change at once.
      for (let start = 0; start < changed.length; start += 50) {
        const batch = await fetchRows(changed.slice(start, start + 50));
        for (const [id, rows] of groupRows(batch)) current.set(id, rows);
      }
      cached = current;
    }
    if (
      cached.size === ids.length &&
      changed.every(
        (id) => relationFingerprint(cached.get(id) ?? []) === manifest[id],
      )
    ) {
      const rows = ids.flatMap((id) => cached.get(id)!);
      if (needsSave) await saveCache(cacheFile, rows);
      const reused = ids.filter((id) => !fetched.has(id)).length;
      console.log(
        `取扱銘柄：${reused}店を再利用、${fetched.size}店を取得（計${rows.length}件）`,
      );
      return rows;
    }
    // A write between the manifest and a data page can shift pagination.
    // Recheck against a fresh manifest before accepting any new cache.
  }
  throw new Error(
    "取扱銘柄の照合に失敗しました。キャッシュは更新していません。",
  );
}
