import assert from "node:assert/strict";
import test from "node:test";
import { registerBrewery } from "../src/lib/brewery-registration";
import { socialPlatform } from "../src/lib/social-links";

const id = "b227e9b6-6536-4a88-9a3a-80c186d2b8b4";
test("inline brewery registration returns a selectable brewery without saving or approving a brand", async () => {
  const calls: unknown[] = [];
  const brewery = await registerBrewery(
    {
      name: " 新しい酒造 ",
      nameKana: " あたらしいしゅぞう ",
      prefecture: "長野県",
      websiteUrl: " https://example.test/ ",
    },
    async (body) => {
      calls.push(body);
      return { id };
    },
  );
  assert.deepEqual(calls, [
    {
      kind: "master",
      type: "brewery",
      id: null,
      data: {
        name: "新しい酒造",
        name_kana: "あたらしいしゅぞう",
        prefecture: "長野県",
        website_url: "https://example.test/",
      },
      reason: null,
    },
  ]);
  assert.deepEqual(brewery, {
    id,
    name: "新しい酒造",
    name_kana: "あたらしいしゅぞう",
    prefecture: "長野県",
    website_url: "https://example.test/",
    is_active: true,
  });
});
test("inline registration does not save invalid data and propagates registration failures", async () => {
  let calls = 0;
  const save = async () => {
    calls++;
    return { id };
  };
  const input = { name: "酒造", nameKana: "", prefecture: "", websiteUrl: "" };
  await assert.rejects(
    registerBrewery({ ...input, name: " " }, save),
    /酒蔵名を入力/,
  );
  await assert.rejects(
    registerBrewery({ ...input, websiteUrl: "javascript:alert(1)" }, save),
    /入力内容を確認/,
  );
  assert.equal(calls, 0);
  await assert.rejects(
    registerBrewery(input, async () => {
      throw new Error("同じ情報が登録されています");
    }),
    /同じ情報が登録/,
  );
});

test("brewery social links are classified by hostname and validated before registration", async () => {
  const input = { name: "酒造", nameKana: "", prefecture: "", websiteUrl: "" };
  const urls = [
    "https://twitter.com/brewery",
    "https://www.instagram.com/brewery/",
    "https://m.facebook.com/brewery",
  ];
  assert.deepEqual(urls.map(socialPlatform), ["x", "instagram", "facebook"]);
  for (const url of [
    "https://x.com.example.test/brewery",
    "https://x.com@not-x.example.test/brewery",
    "https://someone@x.com/brewery",
    "javascript:alert(1)",
  ])
    assert.equal(socialPlatform(url), null);

  const brewery = await registerBrewery(
    { ...input, socialUrls: [` ${urls[0]} `, "", ...urls.slice(1)] },
    async () => ({ id }),
  );
  assert.deepEqual(brewery.social_urls, urls);
  await assert.rejects(
    registerBrewery(
      { ...input, socialUrls: [urls[0], "https://x.com/other"] },
      async () => assert.fail("duplicate platforms must not be saved"),
    ),
    /同じSNSのURLは1件/,
  );
});

test("inline registration saves a custom icon and requests Instagram retrieval", async () => {
  const image = "https://example.test/logo.png";
  const input = {
    name: "酒造",
    nameKana: "",
    prefecture: "",
    websiteUrl: "",
    iconUrl: ` ${image} `,
    socialUrls: ["https://www.instagram.com/brewery/"],
  };
  const brewery = await registerBrewery(input, async (body, source) => {
    assert.equal(source, "instagram-profile");
    assert.equal((body as { breweryIconUrl: string }).breweryIconUrl, image);
    return { id };
  });
  assert.deepEqual(brewery.icon, { image_url: image, use_image_url: true });
  await assert.rejects(
    registerBrewery({ ...input, iconUrl: "" }, async () =>
      assert.fail("an empty image URL must not be saved"),
    ),
    /HTTPSの画像URL/,
  );
});
