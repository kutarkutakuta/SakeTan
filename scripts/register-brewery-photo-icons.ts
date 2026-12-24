import { readFile } from "node:fs/promises";
import postgres from "postgres";

const origin = "https://xn--l8jsqp0k5g.jp";
const candidates = [
  [
    "3b04f7d5-7261-4511-9650-11ac93cd4903",
    "小布施ワイナリー",
    "sogga-pere-et-fils",
  ],
  ["befdadc0-fe07-4379-8537-8fee262c927c", "高木酒造", "juyondai"],
  ["79688c7a-cc5b-4721-b9a6-31e3c8f448f5", "酒千蔵野", "kawanakajima-gen"],
  ["1dfd1e8d-a769-4931-b09c-7384f530050a", "高千代酒造", "takachiyo"],
  ["3f95233c-14e4-4c8b-b8b1-f18872762ab8", "西飯田酒造店", "sekizen"],
  ["01602a34-aad1-4305-8ed5-a0d089bed7d0", "清都酒造場", "kachikoma"],
  ["38b26d61-b87c-469c-926e-6291f398c1e6", "磯自慢酒造", "isojiman"],
  ["9e22ea23-5169-467d-841f-f1076963b892", "廣木酒造本店", "hiroki"],
  ["656936c4-acf5-4ee9-936f-07f997c39141", "山本酒造店", "yamamoto"],
  ["a1d7e2a7-5bd0-46a9-ae54-57053e067c5e", "亀の井酒造", "kudoki-jouzu"],
  ["839c28e5-2dce-4d36-9607-932300b106c6", "長州酒造", "tenbi"],
  ["cec193da-03ed-4148-a26a-35385d52d137", "村祐酒造", "murayu"],
  ["721465e5-f8df-42be-8d5c-4a8d2eaaadb6", "丸尾本店", "yorokobi-gaijin"],
  ["373f5476-7112-4cba-b213-ea7eba3ec30a", "王祿酒造", "ouroku"],
  ["1f83544c-19ae-49f0-a4a3-2c13e1d12e7f", "加藤吉平商店", "born"],
  ["f54db445-cca9-4b7f-b2ba-33e09b9d0bc9", "福禄寿酒造", "ippaku-suisei"],
  ["a89dff47-8f4e-4c11-9c6e-5a2a5e3dc3dd", "山根酒造場", "hiokizakura"],
  ["ed48019b-8108-481e-89b2-de8706747a16", "秋鹿酒造", "akishika"],
  ["bccf125f-ab78-4f1d-9969-ceb3c52318ef", "名手酒造店", "kuroushi"],
  ["1eb1a192-db8e-41cf-9995-42aeea4de97d", "山口酒造場", "niwa-no-uguisu"],
  ["df1d69f7-73b6-4f3f-81f7-149819c841b2", "薩摩金山蔵", "sasshu-masamune"],
  ["ecc8c5fe-9410-4981-8395-7034f3d28f80", "飯沼銘醸", "sugata"],
  ["77ebdcf0-034d-4652-9fbd-daf1f92e0820", "山忠本家酒造", "gikyo"],
  ["fb92d9e7-826a-4020-9c51-84ea5b91abf7", "川鶴酒造", "sanuki-cloudy"],
  ["10d82413-54a8-41df-ae68-1dfeb9663edd", "芳水酒造", "hosui"],
  ["b00b4878-62ec-43c7-bb2e-8f440ba19bef", "呉春", "goshun"],
  ["a2450643-efe5-48bd-ab42-70a325c0e8ea", "町田酒造店", "machida-shuzo"],
  ["d37ab170-d324-4d5e-b7cd-ccee2291cf82", "齋彌酒造店", "yuki-no-bosha"],
  ["a0a76098-5ddb-4186-9b82-dc29a06d093c", "冨士酒造", "eiko-fuji"],
  ["6fbc7ca3-1cd5-434a-9866-111c20b83027", "龍神酒造", "oze-no-yukidoke"],
].map(([id, name, file]) => ({
  id,
  name,
  image_url: `${origin}/brewery-icons/${file}.webp`,
}));

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL が設定されていません。");
  const sql = postgres(url, { max: 1, prepare: false, ssl: "require" });
  try {
    const eligible = sql`
      select b.id, b.name, c.image_url
      from jsonb_to_recordset(${sql.json(candidates)}::jsonb)
        as c(id uuid, name text, image_url text)
      join public.breweries b on b.id = c.id and b.name = c.name
      where b.is_active
        and not exists (
          select 1 from public.brewery_icons i where i.brewery_id = b.id
        )
        and not exists (
          select 1 from public.brewery_instagram_profiles i
          where i.brewery_id = b.id and i.image_url is not null
        )
    `;
    const rows = await sql<{ id: string; name: string; image_url: string }[]>`
      ${eligible}
    `;
    const ids = new Set(rows.map((row) => row.id));
    for (const candidate of candidates) {
      console.log(
        `${ids.has(candidate.id) ? "登録候補" : "対象外"}  ${candidate.name}`,
      );
    }
    if (!process.argv.includes("--apply") || !rows.length) return;

    // Avoid saving URLs that have yet to be deployed or serve a different asset.
    await Promise.all(
      rows.map(async ({ image_url }) => {
        const path = new URL(image_url).pathname;
        const local = await readFile(
          new URL(`../public${path}`, import.meta.url),
        );
        const response = await fetch(image_url, {
          signal: AbortSignal.timeout(8000),
        });
        if (
          !response.ok ||
          !local.equals(Buffer.from(await response.arrayBuffer()))
        )
          throw new Error(`公開画像を確認できませんでした。 ${image_url}`);
      }),
    );

    const registered = await sql<{ brewery_id: string }[]>`
      insert into public.brewery_icons (brewery_id, image_url, use_image_url)
      select id, image_url, true from (${eligible}) candidates
      where id in ${sql([...ids])}
      on conflict (brewery_id) do nothing
      returning brewery_id
    `;
    console.log(`登録 ${registered.length}件`);
  } finally {
    await sql.end();
  }
}

main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "登録に失敗しました。",
  );
  process.exitCode = 1;
});
