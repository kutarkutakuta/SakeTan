import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { createClient } from "@supabase/supabase-js";
import {
  loadBuildRelations,
  relationFingerprint,
} from "../scripts/build-relations";
import type { PublicRelation } from "../scripts/public-details";

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const relation = (shop: number, brand = 1): PublicRelation => ({
  shop_id: uuid(shop),
  brand_id: uuid(brand),
  status: "available",
  last_seen_at: null,
  updated_at: "2026-12-26T00:00:00.123456+00:00",
});

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), "saketan-build-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, "cache.json");
  const calls: (string[] | null)[] = [];
  const state = {
    rows: [relation(1), relation(2)],
    rpcError: "",
    truncate: false,
    onRead: () => {},
  };
  const db = createClient("https://example.test", "anon", {
    global: {
      fetch: async (input) => {
        const url = new URL(String(input));
        if (url.pathname.endsWith("/rpc/shop_brand_build_manifest")) {
          if (state.rpcError)
            return Response.json(
              { code: state.rpcError, message: "RPC error" },
              { status: 404 },
            );
          const ids = new Set(state.rows.map((row) => row.shop_id));
          return Response.json(
            Object.fromEntries(
              Array.from(ids, (id) => [
                id,
                relationFingerprint(state.rows.filter((r) => r.shop_id === id)),
              ]),
            ),
          );
        }
        assert.equal(url.pathname, "/rest/v1/shop_brands");
        assert.equal(url.searchParams.get("order"), "id.asc");
        assert.equal(url.searchParams.get("is_active"), "eq.true");
        assert.equal(
          url.searchParams.get("status"),
          "in.(available,unavailable)",
        );
        const ids =
          url.searchParams.get("shop_id")?.slice(4, -1).split(",") ?? null;
        calls.push(ids);
        state.onRead();
        const offset = Number(url.searchParams.get("offset"));
        const limit = Number(url.searchParams.get("limit"));
        return Response.json(
          state.rows
            .filter((r) => !ids || ids.includes(r.shop_id))
            .slice(offset, offset + limit)
            .slice(0, state.truncate ? -1 : undefined),
        );
      },
    },
  });
  return { state, calls, file, load: () => loadBuildRelations(db, file) };
}

test("build reuses unchanged shops, replaces whole changed groups and removes missing shops", async (t) => {
  const { state, calls, file, load } = await fixture(t);
  assert.deepEqual(await load(), state.rows);
  assert.deepEqual(calls.splice(0), [null]);
  assert.deepEqual(await load(), state.rows);
  assert.deepEqual(calls, []);
  state.rows = [
    relation(1),
    { ...relation(2), status: "unavailable" },
    relation(2, 2),
    relation(3),
  ];
  assert.deepEqual(await load(), state.rows);
  assert.deepEqual(calls.splice(0), [[uuid(2), uuid(3)]]);
  state.rows = [relation(1), relation(2, 2)];
  assert.deepEqual(await load(), state.rows);
  assert.deepEqual(calls.splice(0), [[uuid(2)]]);
  state.rows = [];
  assert.deepEqual(await load(), []);
  assert.deepEqual(calls, []);
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), []);
});

test("pagination, bounded batches and corrupt cache recovery", async (t) => {
  const { state, calls, file, load } = await fixture(t);
  await writeFile(file, "incomplete");
  state.rows = Array.from({ length: 1001 }, (_, i) => relation(1, i + 1));
  assert.deepEqual(await load(), state.rows);
  assert.deepEqual(calls.splice(0), [null, null]);
  state.rows.push(...Array.from({ length: 51 }, (_, i) => relation(i + 2)));
  assert.deepEqual(await load(), state.rows);
  assert.deepEqual(
    calls.map((ids) => ids?.length),
    [50, 1],
  );
});

test("a concurrent edit is rechecked and a persistent mismatch leaves the previous file intact", async (t) => {
  const { state, file, load } = await fixture(t);
  await load();
  state.rows.push(relation(3));
  state.onRead = () => {
    state.rows.push(relation(3, 2));
    state.onRead = () => {};
  };
  assert.deepEqual(await load(), state.rows);
  const previous = await readFile(file, "utf8");
  state.rows.push(relation(4));
  state.truncate = true;
  await assert.rejects(load(), /照合に失敗/);
  assert.equal(await readFile(file, "utf8"), previous);
});

test("missing migration uses the original full read, other RPC failures stop the build", async (t) => {
  const { state, calls, load } = await fixture(t);
  state.rpcError = "PGRST202";
  assert.deepEqual(await load(), state.rows);
  state.rpcError = "";
  assert.deepEqual(await load(), state.rows);
  state.rpcError = "42501";
  await assert.rejects(load(), /RPC error/);
  assert.deepEqual(calls, [null]);
});
