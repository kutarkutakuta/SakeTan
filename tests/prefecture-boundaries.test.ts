import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { prefectures } from "../src/lib/brand-index";
import {
  prefectureAt,
  type PrefectureBoundary,
} from "../src/lib/prefecture-boundaries";

test("the bundled boundaries cover all prefectures and distinguish islands and sea", async () => {
  const { boundaries }: { boundaries: PrefectureBoundary[] } = JSON.parse(
    await readFile(
      new URL("../public/prefecture-boundaries-2026.json", import.meta.url),
      "utf8",
    ),
  );
  assert.deepEqual(
    new Set(boundaries.map(([name]) => name)),
    new Set(prefectures),
  );
  assert.equal(prefectureAt(boundaries, 35.6895, 139.6917), "東京都");
  assert.equal(prefectureAt(boundaries, 35.4478, 139.6425), "神奈川県");
  assert.equal(prefectureAt(boundaries, 43.0642, 141.3469), "北海道");
  assert.equal(prefectureAt(boundaries, 27.0931, 142.1918), "東京都");
  assert.equal(prefectureAt(boundaries, 24.3448, 124.1572), "沖縄県");
  assert.equal(prefectureAt(boundaries, 30, 140), null);
  assert.equal(prefectureAt(boundaries, 37.5665, 126.978), null);
});

test("boundary holes and overlaps do not produce an arbitrary prefecture", () => {
  const square = [0, 0, 100, 0, 0, 100, -100, 0, 0, -100];
  const hole = [40, 40, 20, 0, 0, 20, -20, 0, 0, -20];
  assert.equal(prefectureAt([["A", [[square, hole]]]], 0.0005, 0.0005), null);
  assert.equal(
    prefectureAt(
      [
        ["A", [[square]]],
        ["B", [[square]]],
      ],
      0.0005,
      0.0005,
    ),
    null,
  );
});
