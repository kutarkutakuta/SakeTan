import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { relationFingerprint } from "../scripts/build-relations";
import type { PublicRelation } from "../scripts/public-details";
import { compareShopBrands } from "../src/lib/shop-brand-order";
import { directoryFilters, directoryPage } from "../src/lib/directory-index";
import { pageRoutes } from "../src/lib/footprints";
import type { Brand } from "../src/lib/types";
const db = new PGlite();
const alice = "10000000-0000-4000-8000-000000000001",
  bob = "10000000-0000-4000-8000-000000000002",
  admin = "10000000-0000-4000-8000-000000000003",
  guest = "10000000-0000-4000-8000-000000000004";
let shop: string,
  brand: string,
  otherBrand: string,
  thirdBrand: string,
  invalidBrand: string,
  brewery: string,
  sighting: string;
async function scalar<T = string>(
  sql: string,
  params: unknown[] = [],
): Promise<T> {
  const { rows } = await db.query<Record<string, T>>(sql, params);
  return Object.values(rows[0])[0];
}
async function asUser(id: string | null) {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    id ?? "",
  ]);
  await db.exec("set role " + (id ? "authenticated" : "anon"));
}

test("admin ledger ranking respects personal marks, hidden posts and the top 20 per sort", async () => {
  const ranking = (sort = "record_count", desc = true) =>
    db.query<{ display_name: string; interest_count: number }>(
      "select * from public.admin_ledger_ranking($1,$2)",
      [sort, desc],
    );
  await asUser(null);
  await assert.rejects(ranking(), /permission denied/u);
  await asUser(alice);
  await assert.rejects(ranking(), /administrator access required/u);
  await db.exec("reset role; begin");
  try {
    const second = await scalar(
      "insert into public.shops(name,name_kana,prefecture,city,latitude,longitude) values('第二酒店','だいにさけてん','東京都','港区',35.6,139.7) returning id",
    );
    await db.query(
      `with posts as (
        insert into public.shop_comments(shop_id,user_id,comment,is_visited,is_private,is_deleted,created_at,updated_at)
        values ($1,$2,'内緒',true,true,false,'2026-12-15','2026-12-15'),
               ($1,$2,'削除済み',true,false,true,'2026-12-23','2026-12-23'),
               ($1,$3,'管理者',true,false,false,'2026-12-24','2026-12-24')
        returning id
      ) insert into public.shop_post_brands(post_id,brand_id) select id,$4 from posts`,
      [shop, alice, admin, brand],
    );
    await db.query(
      `insert into saketan_private.ledger_marks(user_id,shop_id,brand_id,checked,marked_at)
       values ($1,$2,null,false,'2026-12-16'),($1,$3,null,true,'2026-12-16'),
              ($1,$3,$4,true,'2026-12-16'),($1,$2,$5,true,'2026-12-16')`,
      [alice, shop, second, brand, otherBrand],
    );
    await db.query(
      `insert into saketan_private.interests(user_id,shop_id,brand_id,marked_at)
       values ($1,$2,null,'2026-12-17 16:00Z'),($1,null,$3,'2026-12-17 08:00Z'),
              ($4,null,$3,'2026-12-16')`,
      [alice, shop, brand, guest],
    );
    await asUser(admin);
    const { rows } = await ranking();
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0], {
      display_name: "Alice",
      shop_count: 1,
      prefecture_count: 1,
      brand_count: 2,
      record_count: 1,
      interest_count: 2,
      last_used: new Date("2026-12-18T00:00:00Z"),
    });
    assert.equal(rows[1].display_name, "匿名ユーザー");
    assert.equal((await ranking("last_used", false)).rows[0].interest_count, 1);
    await db.exec("reset role");
    await db.query(
      `with users as (
        insert into auth.users(id,email)
        select gen_random_uuid(), 'ledger-'||i||'@example.invalid' from generate_series(1,21) i
        returning id
       )
       insert into public.shop_comments(user_id,shop_id,comment)
       select u.id,$1,'公開' from users u cross join generate_series(1,2)`,
      [shop],
    );
    await asUser(admin);
    assert.equal((await ranking()).rows.length, 20);
    assert.equal((await ranking("brand_count")).rows[0].display_name, "Alice");
  } finally {
    await db.exec("rollback; reset role");
  }
});

test("admin access analytics uses Japanese calendar days and ranks shops and brands by period views", async () => {
  const request = (days: number) => db.query("select public.admin_access_analytics($1)", [days]);
  await asUser(null);
  await assert.rejects(request(7), /permission denied/u);
  await asUser(alice);
  await assert.rejects(request(7), /administrator access required/u);
  await asUser(admin);
  await assert.rejects(request(8), /period must be 7 or 30 days/u);

  type Report = {
    daily: { date: string; shop_views: number; brand_views: number; other_views: Record<string, number> }[];
    pages_since: string | null;
    shops: { id: string; views: number }[];
    brands: { id: string; views: number }[];
  };
  await db.exec("reset role; begin");
  try {
    await db.exec("delete from saketan_private.footprint_daily");
    const older = await scalar(
      "insert into public.brands(name) values('解析期間確認酒') returning id",
    );
    const today = await scalar<string>("select (now() at time zone 'Asia/Tokyo')::date::text");
    await db.query(
      `insert into saketan_private.footprint_daily(entity_type,entity_id,viewed_on,views)
       select v.entity_type,v.id,(now() at time zone 'Asia/Tokyo')::date-v.days_ago,v.views
       from (values ('shop',$1::uuid,0,5),('shop',$1,6,3),('shop',$1,7,9),
         ('brand',$2,0,4),('brand',$3,29,15),('brand',$3,30,100),('brand',$3,-1,100),
         ('brewery',$4,0,200)) as v(entity_type,id,days_ago,views)`,
      [shop, brand, older, brewery],
    );
    await db.exec(`insert into saketan_private.page_daily values
      ((now() at time zone 'Asia/Tokyo')::date-7,'my_ledger',9);
      set role service_role`);
    const recordPage = (type: string, id: string | null = null) =>
      scalar<boolean>("select public.record_footprint($1,$2,$3)", [type, id, "e".repeat(64)]);
    const types = Object.keys(pageRoutes);
    for (const type of types) assert.equal(await recordPage(type), true, type);
    assert.equal(await recordPage("map"), false);
    assert.equal(await recordPage("admin"), false);
    assert.equal(await recordPage("map", shop), false);
    await asUser(admin);
    const week = await scalar<Report>("select public.admin_access_analytics(7)");
    assert.equal(week.daily.length, 7);
    assert.deepEqual(week.daily.at(-1), {
      date: today, shop_views: 5, brand_views: 4,
      other_views: { brewery: 200, ...Object.fromEntries(types.map((type) => [type, 1])) },
    });
    assert.deepEqual(week.daily[0].other_views, {});
    assert.deepEqual(week.daily.map(({ shop_views, brand_views }) => [shop_views, brand_views]), [
      [3, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [5, 4],
    ]);
    assert.deepEqual(week.shops.map(({ id, views }) => [id, views]), [[shop, 8]]);
    assert.deepEqual(week.brands.map(({ id, views }) => [id, views]), [[brand, 4]]);
    const month = await scalar<Report>("select public.admin_access_analytics(30)");
    assert.equal(month.daily.length, 30);
    assert.deepEqual(month.daily.at(-8)?.other_views, { my_ledger: 9 });
    assert.equal(month.pages_since, month.daily.at(-8)?.date);
    assert.equal(month.daily[0].brand_views, 15);
    assert.deepEqual(month.shops.map(({ id, views }) => [id, views]), [[shop, 17]]);
    assert.deepEqual(month.brands.map(({ id, views }) => [id, views]), [[older, 15], [brand, 4]]);
  } finally {
    await db.exec("rollback");
  }
});

test("directory pages apply filters and ranking before returning public rows", async () => {
  await db.exec("begin");
  try {
    await db.exec("reset role");
    const directoryBrewery = await scalar(
      "insert into public.breweries(name,name_kana,prefecture) values('一覧試験蔵','いちらんしけんぐら','長野県') returning id",
    );
    await db.query(
      `insert into public.brands(name,name_kana,brewery_id,sakenowa_area_rank)
       select '一覧限定酒' || lpad(n::text,2,'0'),'づくり' || lpad(n::text,2,'0'),$1,
       case when n<5 then n end from generate_series(1,63) n`,
      [directoryBrewery],
    );
    const { rows: fixtures } = await db.query<Brand>(
      "select * from public.brands where brewery_id=$1 order by id",
      [directoryBrewery],
    );
    const brandId = fixtures[0].id;
    const target = await scalar(
      "insert into public.shops(name,name_kana,prefecture,city,latitude,longitude,seeking_brand_info) values('一覧限定酒店','いちらんげんてい','長野県','長野市東町',36.6,138.2,true) returning id",
    );
    await db.query("insert into public.shop_brands(shop_id,brand_id,status) values($1,$2,'available')", [target, brandId]);
    await db.query("update public.brands set is_active=false where id=$1", [fixtures[1].id]);
    await asUser(null);

    type Page = {
      items: Array<{ id: string }>;
      suggestions: Array<{ id: string }>;
      count: number;
      total: number;
      page: number;
      start: number;
      counts: Record<string, number>;
    };
    const brandPage = await scalar<Page>(
      "select public.public_directory_page('brand','ずくり','ranking',999,array['長野県'])",
    );
    const expected = directoryPage(
      "brand",
      fixtures.filter(({ id }) => id !== fixtures[1].id)
        .map((brand) => ({ ...brand, prefecture: "長野県", carrying_shop_count: Number(brand.id === brandId) })),
      directoryFilters(new URLSearchParams("q=ずくり&prefectures=長野県&page=999")),
    );
    assert.equal(brandPage.count, 62);
    assert.equal(brandPage.page, 2);
    assert.equal(brandPage.start, 60);
    assert.deepEqual(brandPage.items.map(({ id }) => id), expected.items.map(({ id }) => id));

    const matchingBrewery = await scalar<Page>(
      "select public.public_directory_page('brewery','ヅクリ')",
    );
    assert.equal(matchingBrewery.count, 1);
    assert.equal(matchingBrewery.items[0].id, directoryBrewery);
    assert.equal(matchingBrewery.suggestions.length, 8);

    const shops = await scalar<Page>(
      `select public.public_directory_page('shop','一覧限定','region',1,
         p_brand_id=>$1,p_region_prefecture=>'長野県',p_region_city=>'長野市',p_seeking=>true)`,
      [brandId],
    );
    assert.equal(shops.count, 1);
    assert.equal(shops.items[0].id, target);
    assert.equal(shops.counts[target], 1);
    assert.ok(shops.total >= shops.count);
    assert.equal(shops.suggestions.length, 8);
  } finally {
    await db.exec("rollback");
  }
});

test("directory region order groups matching brands by prefecture and brewery before ranking them", async () => {
  await db.exec("reset role; begin");
  try {
    const breweryRows = await db.query<{ id: string; name: string }>(`
      insert into public.breweries(name,name_kana,prefecture)
      values ('地域順試験 北','わきた','北海道'),
             ('地域順試験 南い','いみなみ','沖縄県'),
             ('地域順試験 南あ','あみなみ','沖縄県')
      returning id,name`);
    const [north, southSecond, southFirst] = breweryRows.rows;
    await db.query(
      `insert into public.brands(name,name_kana,brewery_id,sakenowa_rank)
       values ('地域順試験 北','わきた',$1,null),
              ('地域順試験 南い','いみなみ',$2,1),
              ('地域順試験 南あ下位','あかみなみ',$3,20),
              ('地域順試験 南あ上位','わかみなみ',$3,10)`,
      [north.id, southSecond.id, southFirst.id],
    );
    await asUser(null);
    const page = (type: string) =>
      scalar<{ items: Array<{ name: string }> }>(
        `select public.public_directory_page($1,'地域順試験','region',
           p_prefecture_order=>array['北海道','沖縄県'])`,
        [type],
      );
    assert.deepEqual(
      (await page("brand")).items.map(({ name }) => name),
      [
        "地域順試験 北",
        "地域順試験 南あ上位",
        "地域順試験 南あ下位",
        "地域順試験 南い",
      ],
    );
    assert.deepEqual(
      (await page("brewery")).items.map(({ name }) => name),
      [north.name, southFirst.name, southSecond.name],
    );
  } finally {
    await db.exec("rollback");
  }
});

test("brewery master saves, publishes and clears social links with one URL per platform", async () => {
  const urls = [
    "https://x.com/test-brewery",
    "https://www.instagram.com/test-brewery/",
    "https://m.facebook.com/test-brewery",
  ];
  await asUser(admin);
  const id = await scalar("select public.save_master('brewery',null,$1)", [
    JSON.stringify({ name: "SNS検証酒造", social_urls: urls }),
  ]);
  for (const invalid of [
    ["https://x.com.test/brewery"],
    ["https://x.com/brewery", "https://twitter.com/brewery"],
    ["https://x.com@invalid.test/brewery"],
  ])
    await assert.rejects(
      db.query("select public.save_master('brewery',$1,$2)", [
        id,
        JSON.stringify({ social_urls: invalid }),
      ]),
      /brewery_social_urls_valid/,
    );
  await asUser(null);
  assert.deepEqual(
    await scalar<string[]>(
      "select social_urls from public.breweries where id=$1",
      [id],
    ),
    urls,
  );
  await asUser(admin);
  await db.query(
    "select public.save_master('brewery',$1,'{\"social_urls\":[]}')",
    [id],
  );
  assert.deepEqual(
    await scalar<string[]>(
      "select social_urls from public.breweries where id=$1",
      [id],
    ),
    [],
  );
});

test("only admins can change independently scoped shopping ad settings", async () => {
  await db.exec("reset role; begin");
  try {
    await asUser(null);
    assert.equal(await scalar<boolean>("select show_publicly from public.shopping_ad_settings"), false);
    assert.equal(await scalar<boolean>("select show_locally from public.shopping_ad_settings"), true);
    const defaultDeprioritized = ["十四代", "新政", "而今", "花陽浴", "ソガペールエフィス"];
    assert.deepEqual(
      await scalar<string[]>("select ranking_deprioritized_local from public.shopping_ad_settings"),
      defaultDeprioritized,
    );
    await db.exec("savepoint anon_shopping_settings");
    await assert.rejects(
      db.exec("update public.shopping_ad_settings set show_locally=false"),
      /permission denied/,
    );
    await db.exec("rollback to savepoint anon_shopping_settings");

    await asUser(alice);
    assert.equal(
      (await db.query("update public.shopping_ad_settings set show_locally=false, ranking_deprioritized_local=array['赤武'] returning singleton")).rows.length,
      0,
    );

    await asUser(admin);
    await db.exec("update public.shopping_ad_settings set show_locally=false, ranking_deprioritized_local=array['赤武']");
    assert.equal(await scalar<boolean>("select show_locally from public.shopping_ad_settings"), false);
    assert.equal(await scalar<boolean>("select show_publicly from public.shopping_ad_settings"), false);
    assert.deepEqual(
      await scalar<string[]>("select ranking_deprioritized_local from public.shopping_ad_settings"),
      ["赤武"],
    );
    assert.deepEqual(
      await scalar<string[]>("select ranking_deprioritized_public from public.shopping_ad_settings"),
      defaultDeprioritized,
    );
  } finally {
    await db.exec("rollback");
  }
});

test("only admins can change Instagram profile visibility and can always preview active profiles", async () => {
  await db.exec("reset role; begin");
  try {
    const image = "https://scontent.cdninstagram.com/brewery.jpg";
    const socials = ["https://www.instagram.com/test_brewery/"];
    await db.query("update public.breweries set social_urls=$2 where id=$1", [
      brewery,
      socials,
    ]);
    await db.query(
      "insert into public.brewery_instagram_profiles(brewery_id,username,image_url) values($1,'test_brewery',$2)",
      [brewery, image],
    );
    await db.query(
      "insert into public.shop_instagram_profiles(shop_id,username,image_url) values($1,'test_shop',$2)",
      [shop, image],
    );
    const searchResult = () =>
      db.query<{
        id: string;
        breweries: { instagram_profile: unknown } | null;
      }>(
        "select id,breweries from public.search_brands_with_brewery_profiles('試験の酒')",
      );
    const breweryProfile = async () =>
      (await searchResult()).rows.find(({ id }) => id === brand)?.breweries;
    const shopProfile = () =>
      scalar<{ username: string; image_url: string } | null>(
        "select instagram_profile from public.shop_directory() where id=$1",
        [shop],
      );
    const shown = () =>
      scalar<boolean>(
        "select show_publicly from public.instagram_profile_settings",
      );
    const setVisibility = (value: boolean) =>
      db.query(
        "update public.instagram_profile_settings set show_publicly=$1 returning show_publicly",
        [value],
      );

    await asUser(null);
    assert.equal(await shown(), false);
    assert.equal(await breweryProfile(), null);
    assert.equal(await shopProfile(), null);
    await db.exec("savepoint anonymous_visibility_update");
    await assert.rejects(setVisibility(true), /permission denied/);
    await db.exec("rollback to savepoint anonymous_visibility_update");

    await asUser(alice);
    assert.equal((await setVisibility(true)).rows.length, 0);
    assert.equal(await shown(), false);
    assert.equal(await breweryProfile(), null);
    assert.equal(await shopProfile(), null);

    await asUser(admin);
    assert.deepEqual((await breweryProfile())?.instagram_profile, {
      username: "test_brewery",
      image_url: image,
    });
    assert.deepEqual(await shopProfile(), {
      username: "test_shop",
      image_url: image,
    });
    assert.equal((await setVisibility(true)).rows.length, 1);

    await asUser(null);
    const { rows } = await searchResult();
    const original = await db.query<{ id: string }>(
      "select id from public.search_brands('試験の酒')",
    );
    assert.deepEqual(
      rows.map(({ id }) => id),
      original.rows.map(({ id }) => id),
    );
    assert.deepEqual(
      rows.find(({ id }) => id === brand)?.breweries?.instagram_profile,
      { username: "test_brewery", image_url: image },
    );
    assert.deepEqual(await shopProfile(), {
      username: "test_shop",
      image_url: image,
    });
    await db.exec("reset role");
    await db.query("update public.breweries set is_active=false where id=$1", [
      brewery,
    ]);
    await asUser(null);
    assert.equal(await breweryProfile(), null);
    await asUser(admin);
    assert.equal((await setVisibility(false)).rows.length, 1);
    await asUser(null);
    assert.equal(await shopProfile(), null);
  } finally {
    await db.exec("rollback");
  }
});

test("deleting an auth account clears personal data and keeps shared registration and history", async () => {
  await db.exec("reset role; begin");
  try {
    const deletedUser = "10000000-0000-4000-8000-000000000014";
    await db.query(
      "insert into auth.users(id,email) values($1,'remove@example.invalid')",
      [deletedUser],
    );
    await asUser(deletedUser);
    const shopId = await scalar(
      "select public.save_master('shop',null,$1,'個人メモ')",
      [
        JSON.stringify({
          name: "削除検証酒屋",
          name_kana: "さくじょけんしょうさかや",
          prefecture: "東京都",
          city: "千代田区",
          latitude: 35.68,
          longitude: 139.76,
        }),
      ],
    );
    const sightingId = await scalar(
      "select public.post_sighting($1,$2,current_date,'本人のメモ')",
      [shopId, brand],
    );
    await scalar("select public.post_shop_comment($1,'本人のコメント')", [
      shopId,
    ]);
    await asUser(bob);
    const keptComment = await scalar(
      "select public.post_shop_comment($1,'ほかの人のコメント')",
      [shopId],
    );

    await db.exec("reset role");
    const sessionId = await scalar(
      "insert into auth.sessions(user_id) values($1) returning id",
      [deletedUser],
    );
    await asUser(deletedUser);
    await db.query("select set_config('request.jwt.claims',$1,true)", [
      JSON.stringify({ session_id: sessionId }),
    ]);
    await db.query("select public.delete_own_account(false)");
    await db.exec("reset role");
    assert.equal(
      await scalar("select exists(select 1 from auth.users where id=$1)", [
        deletedUser,
      ]),
      false,
    );
    assert.equal(
      await scalar("select exists(select 1 from auth.sessions where id=$1)", [
        sessionId,
      ]),
      false,
    );
    assert.equal(
      await scalar("select exists(select 1 from public.users where id=$1)", [
        deletedUser,
      ]),
      false,
    );
    assert.equal(
      await scalar(
        "select created_by is null and is_active from public.shops where id=$1",
        [shopId],
      ),
      true,
    );
    assert.equal(
      await scalar(
        "select is_active from public.shop_brands where shop_id=$1 and brand_id=$2",
        [shopId, brand],
      ),
      true,
    );
    assert.equal(
      await scalar(
        "select user_id is null and comment is null from public.sightings where id=$1",
        [sightingId],
      ),
      true,
    );
    assert.deepEqual(
      (
        await db.query("select id from public.shop_comments where shop_id=$1", [
          shopId,
        ])
      ).rows,
      [{ id: keptComment }],
    );

    await asUser(bob);
    assert.equal(
      await scalar(
        "select user_name from public.history_page('shop',$1) where action='create'",
        [shopId],
      ),
      "削除済みユーザー",
    );
    assert.equal(
      await scalar(
        "select reason is null and not (after_data ? 'created_by') from public.history_page('shop',$1) where action='create'",
        [shopId],
      ),
      true,
    );
    await assert.rejects(
      db.query("select public.edit_sighting($1,current_date,'変更',false)", [
        sightingId,
      ]),
      /この投稿を変更できません/,
    );
  } finally {
    await db.exec("rollback");
  }
});

test("account deletion can keep only published comments anonymously", async () => {
  await db.exec("reset role; begin");
  try {
    const deletedUser = "10000000-0000-4000-8000-000000000015";
    await db.query(
      "insert into auth.users(id,email) values($1,'keep@example.invalid')",
      [deletedUser],
    );
    const {
      rows: [published, removed],
    } = await db.query<{ id: string }>(
      `insert into public.shop_comments(shop_id,user_id,comment,is_deleted,created_at)
       values($1,$2,'残すコメント',false,now()+interval '1 second'),
             ($1,$2,'削除済みコメント',true,now())
       returning id`,
      [shop, deletedUser],
    );
    await asUser(deletedUser);
    await db.exec("savepoint missing_session");
    await assert.rejects(
      db.query("select public.delete_own_account(true)"),
      /insufficient_privilege/,
    );
    await db.exec("rollback to savepoint missing_session; reset role");
    const sessionId = await scalar(
      "insert into auth.sessions(user_id) values($1) returning id",
      [deletedUser],
    );
    await asUser(deletedUser);
    await db.query("select set_config('request.jwt.claims',$1,true)", [
      JSON.stringify({ session_id: sessionId }),
    ]);
    await db.query("select public.delete_own_account(true)");
    await asUser(null);
    assert.deepEqual(
      (
        await db.query(
          "select id,user_id,posted_anonymously from public.shop_comments where id in ($1,$2)",
          [published.id, removed.id],
        )
      ).rows,
      [{ id: published.id, user_id: null, posted_anonymously: true }],
    );
    assert.equal(
      await scalar(
        "select user_name from public.latest_shop_comments(array[$1::uuid]) where id=$2",
        [shop, published.id],
      ),
      "匿名",
    );
    await asUser(bob);
    await assert.rejects(
      db.query("select public.edit_shop_comment($1,'他人による編集',false)", [
        published.id,
      ]),
      /insufficient_privilege/,
    );
  } finally {
    await db.exec("rollback");
  }
});

test("Instagram edits cache eligible profiles without overwriting newer or changed links", async () => {
  await db.exec("reset role; begin");
  try {
    const first = ["https://www.instagram.com/first_account/"];
    const second = ["https://www.instagram.com/second_account/"];
    const image = "https://scontent.cdninstagram.com/avatar.jpg";
    const save = (
      type: "shop" | "brewery",
      id: string,
      links: string[],
      username: string,
      startedAt: string,
    ) =>
      scalar<boolean>(
        "select public.save_instagram_profile_on_edit($1,$2,$3,$4,$5,$6)",
        [type, id, links, username, image, startedAt],
      );
    await db.query("update public.shops set social_urls=$2 where id=$1", [
      shop,
      first,
    ]);
    await db.query("update public.breweries set social_urls=$2 where id=$1", [
      brewery,
      second,
    ]);

    assert.equal(
      await save("shop", shop, first, "first_account", "2026-01-01"),
      true,
    );
    assert.equal(
      await save("brewery", brewery, second, "second_account", "2026-01-01"),
      true,
    );
    assert.equal(
      await save("shop", shop, first, "first_account", "2026-01-01"),
      false,
    );
    await db.query("update public.shops set social_urls=$2 where id=$1", [
      shop,
      second,
    ]);
    assert.equal(
      await save("shop", shop, first, "first_account", "2026-01-01"),
      false,
    );
    assert.equal(
      await save("shop", shop, second, "second_account", "2026-01-01"),
      true,
    );

    await asUser(alice);
    await assert.rejects(
      save("shop", shop, second, "second_account", "2026-01-01"),
      /permission denied/,
    );
  } finally {
    await db.exec("rollback");
  }
});

before(async () => {
  await db.exec(
    `create role anon;create role authenticated;create role service_role;create schema auth;create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}',is_anonymous boolean not null default false);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema public,auth to anon,authenticated,service_role;`,
  );
  await db.exec(`
    create table auth.sessions(
      id uuid primary key default gen_random_uuid(),
      user_id uuid not null references auth.users(id) on delete cascade
    );
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
    $$;
  `);
  const directory = new URL("../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(directory))
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    const migration = await readFile(new URL(file, directory), "utf8");
    await db.exec(
      migration.replace("create extension if not exists pgcrypto;", ""),
    );
  }
  for (const [id, name] of [
    [alice, "Alice"],
    [bob, "Bob"],
    [admin, "Admin"],
    [guest, "Guest"],
  ])
    await db.query(
      "insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3)",
      [
        id,
        name + "@example.invalid",
        JSON.stringify({ full_name: name, role: "admin" }),
      ],
    );
  await db.query("update auth.users set is_anonymous=true where id=$1", [
    guest,
  ]);
  await db.query("update public.users set role='admin' where id=$1", [admin]);
  await db.exec("reset role");
  brewery = await scalar(
    "insert into public.breweries(name,name_kana,prefecture,source,source_id) values('試験酒造','しけんしゅぞう','長野県','sakenowa','brewery-1') returning id",
  );
  brand = await scalar(
    "insert into public.brands(name,name_kana,brewery_id,source,source_id) values('試験の酒','しけんのさけ',$1,'sakenowa','brand-1') returning id",
    [brewery],
  );
  await scalar(
    "insert into public.brands(name,name_kana,source,source_id) values('作','ざく','sakenowa','brand-zaku') returning id",
  );
  otherBrand = await scalar(
    "insert into public.brands(name,source,source_id) values('別の試験酒','sakenowa','brand-2') returning id",
  );
  thirdBrand = await scalar(
    "insert into public.brands(name,source,source_id) values('三つ目の試験酒','sakenowa','brand-3') returning id",
  );
  invalidBrand = await scalar(
    "insert into public.brands(name,source,source_id) values('誤情報の試験酒','sakenowa','brand-4') returning id",
  );
  await asUser(alice);
  shop = await scalar("select public.save_master('shop',null,$1)", [
    JSON.stringify({
      name: "【テスト】酒屋",
      name_kana: "てすとさかや",
      prefecture: "東京都",
      city: "千代田区",
      latitude: 35.68,
      longitude: 139.76,
    }),
  ]);
});
after(() => db.close());

test("shop sharing follows the source only, preserves local edits and supports both detach modes", async () => {
  await db.exec("reset role; begin");
  try {
    await asUser(admin);
    const data = (name: string) =>
      JSON.stringify({
        name,
        name_kana: "しけん",
        prefecture: "長野県",
        city: "長野市",
        latitude: 36.65,
        longitude: 138.18,
      });
    const state = (id: string) =>
      scalar<{
        revision: string | null;
        inheritedCount: number;
        shared: boolean;
      }>("select public.admin_shop_brand_sharing($1)", [id]);
    const save = async (
      id: string | null,
      source: string | null,
      shared = true,
      keep = true,
    ) =>
      scalar(
        "select public.admin_save_shop_with_sharing($1,$2,null,$3,$4,$5,$6,false,null)",
        [
          id,
          data(id ? "一号店" : "二号店"),
          source,
          shared,
          keep,
          id ? (await state(id)).revision : null,
        ],
      );
    const set = (id: string, b: string, status = "available") =>
      scalar("select public.set_shop_brand_status($1,$2,$3)", [id, b, status]);
    const has = (id: string, b: string) =>
      scalar<boolean>(
        "select exists(select 1 from public.shop_brands where shop_id=$1 and brand_id=$2 and is_active and status='available')",
        [id, b],
      );
    const branch = await scalar("select public.save_master('shop',null,$1)", [
      data("一号店"),
    ]);
    await set(shop, brand);
    await set(shop, otherBrand);
    await set(branch, brand);
    await set(branch, thirdBrand);
    await db.exec("reset role");
    await db.query(
      "update public.shop_brands set last_seen_at='2026-01-01' where shop_id=$1",
      [shop],
    );
    await asUser(admin);
    await save(branch, shop);
    const second = await save(null, shop);
    assert.equal((await state(branch)).inheritedCount, 2);
    assert.equal(await has(branch, thirdBrand), true);
    assert.equal(await has(second, thirdBrand), false);
    // An explicit one-off copy can fill the source from a better documented
    // branch. The original listing remains local to that branch.
    await scalar("select public.copy_shop_brands($1,$2)", [branch, [shop]]);
    assert.equal(await has(shop, thirdBrand), true);
    assert.equal(await has(second, thirdBrand), true);
    await set(shop, thirdBrand, "unavailable");
    assert.equal(await has(branch, thirdBrand), true);
    assert.equal(await has(second, thirdBrand), false);
    assert.equal(
      await scalar(
        "select last_seen_at from public.shop_brands where shop_id=$1 and brand_id=$2",
        [branch, otherBrand],
      ),
      null,
    );
    assert.equal(
      await scalar(
        "select carrying_shop_count from public.brands where id=$1",
        [brand],
      ),
      3,
    );
    await set(branch, otherBrand, "unavailable");
    assert.equal(await has(shop, otherBrand), true);
    assert.equal(await has(second, otherBrand), true);
    await set(shop, otherBrand, "incorrect");
    assert.equal(await has(second, otherBrand), false);
    await set(shop, otherBrand);
    assert.equal(await has(second, otherBrand), true);
    assert.equal(await has(branch, otherBrand), false);
    await set(branch, invalidBrand);
    assert.equal(await has(shop, invalidBrand), false);
    assert.equal(await has(second, invalidBrand), false);
    await set(shop, invalidBrand);
    assert.equal(await has(second, invalidBrand), true);
    await set(shop, invalidBrand, "unavailable");
    assert.equal(await has(branch, invalidBrand), true);
    assert.equal(await has(second, invalidBrand), false);
    await save(second, shop, false);
    await save(branch, null, false, false);
    assert.equal(await has(branch, brand), false);
    assert.equal(await has(branch, thirdBrand), true);
    assert.equal(await has(branch, invalidBrand), true);
    await set(shop, brand, "unavailable");
    assert.equal(await has(second, brand), true);
    await set(shop, brand);
    await save(branch, shop);
    assert.equal(await has(branch, brand), true);
    assert.equal(await has(branch, otherBrand), false);
    await assert.rejects(save(shop, branch), /1段階/);
  } finally {
    await db.exec("rollback");
  }
  await asUser(alice);
  await assert.rejects(
    scalar(
      "select public.admin_save_shop_with_sharing($1,'{}',null,null,false,true,null,false,null)",
      [shop],
    ),
    /管理者/,
  );
  await assert.rejects(
    scalar("select public.admin_shop_brand_sharing($1)", [shop]),
    /管理者/,
  );
});
test("dealer monitoring keeps unacknowledged changes even if a sibling page fails", async () => {
  await db.exec("reset role; begin");
  try {
    await asUser(admin);
    const urls = ["https://example.com/x", "https://example.com/y"];
    const id = await scalar(
      "select public.admin_save_dealer_source($1,null,$2)",
      [brewery, urls],
    );
    const read = async () => {
      await asUser(admin);
      return (
        await scalar<
          {
            revision: string;
            alerts: number;
            pending: number;
            last_error: string | null;
            changes: { url: string; before: string; after: string }[] | null;
          }[]
        >("select public.admin_dealer_sources($1)", [id])
      )[0];
    };
    const act = async (action: string) => {
      const s = await read();
      await scalar("select public.admin_update_dealer_source($1,$2,$3,$4)", [
        id,
        s.revision,
        action,
        [urls[1]],
      ]);
    };
    const visit = async (index: number, content: string | null) => {
      await db.exec("reset role;set role service_role");
      const job = await scalar<{
        token: string;
        url: string;
        match: boolean;
        hash: string | null;
      }>("select public.claim_dealer_page()");
      assert.equal(job.url, urls[index]);
      assert.equal(job.match, false);
      await scalar("select public.finish_dealer_page($1,$2,$3,null,$4,$5)", [
        job.token,
        job.url,
        content,
        content === null ? "HTTP 503" : null,
        content === job.hash ? null : content,
      ]);
    };
    await visit(0, "east");
    await visit(1, "west");
    assert.equal((await read()).alerts, 0);
    await act("run");
    await visit(0, null);
    await visit(1, "west updated");
    const latest = await read();
    assert.equal(latest.pending, 0);
    assert.match(latest.last_error!, /HTTP 503/);
    assert.equal(latest.changes?.[0].before, "west");
    assert.equal(latest.changes?.[0].after, "west updated");
    assert.equal(
      await scalar<number>("select public.admin_dealer_alert_count()"),
      1,
    );
    await act("run");
    await visit(0, "east");
    await visit(1, "west updated");
    assert.equal((await read()).alerts, 1);
    await act("ack");
    assert.equal((await read()).alerts, 0);
  } finally {
    await db.exec("rollback");
  }
});
test("dealer review compares complete page sets and never removes a shop brand", async () => {
  await db.exec("reset role; begin");
  try {
    const urls = ["https://example.com/east", "https://example.com/west"];
    const save = "select public.admin_save_dealer_source($1,$2,$3,p_match_urls=>$3)";
    await asUser(admin);
    const catalog = await scalar<{ id: string; brands: { id: string }[] }[]>(
      "select public.admin_dealer_catalog()",
    );
    assert.ok(
      catalog.find((b) => b.id === brewery)?.brands.some((x) => x.id === brand),
    );
    const id = await scalar(save, [brewery, brand, urls]);
    const read = async () => {
      await asUser(admin);
      return (
        await scalar<
          {
            revision: string;
            pending: number;
            last_error: string | null;
            items: { kind: string; key: string }[] | null;
          }[]
        >("select public.admin_dealer_sources($1)", [id])
      )[0];
    };
    const action = async (op: string, keys: string[] = []) => {
      const s = await read();
      return scalar<number>(
        "select public.admin_update_dealer_source($1,$2,$3,$4)",
        [id, s.revision, op, keys],
      );
    };
    const page = async (
      index: number,
      keys: string[],
      error: string | null = null,
    ) => {
      await db.exec("reset role;set role service_role");
      const job = await scalar<{ url: string; token: string }>(
        "select public.claim_dealer_page()",
      );
      assert.equal(job.url, urls[index]);
      return scalar<boolean>(
        "select public.finish_dealer_page($1,$2,$3,$4,$5)",
        [
          job.token,
          job.url,
          keys.join(","),
          JSON.stringify(
            keys.map((key) => ({
              key,
              name: key,
              shop_id: key === "A" ? shop : null,
            })),
          ),
          error,
        ],
      );
    };
    await page(0, ["A"]);
    assert.equal((await read()).pending, 0);
    await page(1, ["B"]);
    assert.equal((await read()).pending, 2);
    await action("exclude", ["B"]);
    assert.equal((await read()).pending, 1);
    assert.equal(await action("approve", ["A", "B", "fake"]), 1);
    assert.equal((await read()).pending, 0);
    await action("run");
    await page(0, ["C"]);
    assert.equal(await page(1, [], "HTTP 500"), false);
    assert.match((await read()).last_error!, /HTTP 500/);
    assert.equal((await read()).pending, 0);
    await action("run");
    await page(0, ["C"]);
    await page(1, ["A", "B"]);
    assert.equal((await read()).pending, 1);
    await action("run");
    await page(0, ["C"]);
    await page(1, ["B"]);
    assert.equal(
      (await read()).items?.find((r) => r.key === "A")?.kind,
      "missing",
    );
    assert.equal(
      await scalar(
        "select status from public.shop_brands where shop_id=$1 and brand_id=$2",
        [shop, brand],
      ),
      "available",
    );
  } finally {
    await db.exec("rollback");
  }
  await asUser(alice);
  await assert.rejects(
    scalar("select public.admin_dealer_sources()"),
    /administrator/,
  );
  await assert.rejects(
    scalar("select public.claim_dealer_page()"),
    /permission denied/,
  );
});
test("anonymous build manifest matches the ordered public rows and drops empty shops", async () => {
  await db.exec("reset role; begin; set local timezone = 'UTC'");
  try {
    const id = await scalar(
      "insert into public.shops(name,name_kana,prefecture,city,latitude,longitude) values('差分検証店','さぶん','東京都','千代田区',35.6,139.7) returning id",
    );
    await db.query(
      `insert into public.shop_brands(shop_id,brand_id,status,last_seen_at,is_active)
       values ($1,$2,'available',null,true),($1,$3,'unavailable','2026-12-01',true),
              ($1,$4,'incorrect',null,true),($1,$5,'available',null,false)`,
      [id, brand, otherBrand, thirdBrand, invalidBrand],
    );
    const verify = async (count: number) => {
      await asUser(null);
      const manifest = await scalar<Record<string, string>>(
        "select public.shop_brand_build_manifest()",
      );
      const rows = await scalar<PublicRelation[]>(
        `select coalesce(json_agg(r),'[]') from (
          select shop_id,brand_id,status,last_seen_at,updated_at
          from public.shop_brands where shop_id=$1 and is_active
          and status in ('available','unavailable') order by id
        ) r`,
        [id],
      );
      assert.equal(rows.length, count);
      assert.equal(manifest[id], count ? relationFingerprint(rows) : undefined);
      await db.exec("reset role");
      return manifest[id];
    };
    const before = await verify(2);
    await db.query(
      "update public.shop_brands set last_seen_at='2026-12-02' where shop_id=$1 and brand_id=$2",
      [id, brand],
    );
    assert.notEqual(await verify(2), before);
    await db.query("delete from public.shop_brands where shop_id=$1", [id]);
    await verify(0);
  } finally {
    await db.exec("rollback; reset role");
  }
});

test("stored brand shop counts track batch, shop visibility, relinking and deletion without brand history", async () => {
  await asUser(admin);
  await db.exec("reset role; begin");
  try {
    const house = await scalar(
      "insert into public.breweries(name) values('件数検証蔵') returning id",
    );
    const first = await scalar(
      "insert into public.brands(name,brewery_id) values('件数検証銘柄A',$1) returning id",
      [house],
    );
    const second = await scalar(
      "insert into public.brands(name,brewery_id) values('件数検証銘柄B',$1) returning id",
      [house],
    );
    const insertShop = (name: string, active: boolean) =>
      scalar(
        "insert into public.shops(name,name_kana,prefecture,city,latitude,longitude,is_active) values($1,'けんすう', '東京都','千代田区',35.6,139.7,$2) returning id",
        [name, active],
      );
    const activeShop = await insertShop("件数検証店A", true);
    const inactiveShop = await insertShop("件数検証店B", false);
    const ids = [first, second];
    const historyCount = () =>
      scalar<number>(
        "select count(*)::integer from public.change_histories where entity_type='brand' and entity_id=any($1::uuid[])",
        [ids],
      );
    const initialHistoryCount = await historyCount();
    const checkCounts = async (expected: number[]) => {
      const current = await scalar<number[]>(
        "select array(select carrying_shop_count from public.brands where id=any($1::uuid[]) order by array_position($1::uuid[],id))",
        [ids],
      );
      const legacy = await scalar<Record<string, number>>(
        "select public.brand_carrying_shop_counts($1)",
        [ids],
      );
      assert.deepEqual(current, expected);
      assert.deepEqual(current, ids.map((id) => legacy[id] ?? 0));
    };
    await checkCounts([0, 0]);
    await db.query(
      `insert into public.shop_brands(shop_id,brand_id,status)
       values($1,$3,'available'),($1,$4,'available'),($2,$3,'available')`,
      [activeShop, inactiveShop, first, second],
    );
    await checkCounts([1, 1]);
    assert.equal(
      await scalar<number>(
        "select public.unranked_brewery_shop_count(b) from public.breweries b where id=$1",
        [house],
      ),
      1,
    );
    await db.query("update public.shops set is_active=true where id=$1", [
      inactiveShop,
    ]);
    await checkCounts([2, 1]);
    await db.query(
      "update public.shop_brands set last_seen_at=current_date where shop_id=$1",
      [activeShop],
    );
    await checkCounts([2, 1]);
    await db.query(
      "update public.shop_brands set status='unavailable' where shop_id=$1 and brand_id=$2",
      [activeShop, first],
    );
    await checkCounts([1, 1]);
    await db.query(
      "delete from public.shop_brands where shop_id=$1 and brand_id=$2",
      [activeShop, first],
    );
    await db.query("update public.shop_brands set brand_id=$1 where brand_id=$2", ids);
    await checkCounts([2, 0]);
    await db.query("update public.shop_brands set is_active=false where brand_id=$1", [first]);
    await checkCounts([0, 0]);
    assert.equal(await historyCount(), initialHistoryCount);
  } finally {
    await db.exec("rollback");
  }
});

test("only admins can request brand information, while public browsing and ordinary edits preserve it", async () => {
  await asUser(alice);
  assert.equal(
    await scalar<boolean>(
      "select seeking_brand_info from public.shops where id=$1",
      [shop],
    ),
    false,
  );
  for (const id of [null, guest, alice, bob]) {
    await asUser(id);
    for (const value of [true, false])
      await assert.rejects(
        db.query("select public.save_master('shop',$1,$2,'情報不足を確認')", [
          shop,
          JSON.stringify({ seeking_brand_info: value }),
        ]),
      );
  }
  await asUser(alice);
  await assert.rejects(
    db.query("select public.save_master('shop',null,$1)", [
      JSON.stringify({ name: "不正な情報募集", seeking_brand_info: true }),
    ]),
    /管理者だけ変更/,
  );
  await assert.rejects(
    db.query("update public.shops set seeking_brand_info=true where id=$1", [
      shop,
    ]),
  );

  await asUser(admin);
  await db.query("select public.save_master('shop',$1,$2)", [
    shop,
    JSON.stringify({ seeking_brand_info: true }),
  ]);
  const history = await scalar(
    "select id from public.change_histories where entity_id=$1 and after_data->>'seeking_brand_info'='true' order by created_at desc limit 1",
    [shop],
  );
  assert.equal(
    await scalar<boolean>(
      "select (before_data->>'seeking_brand_info')::boolean from public.change_histories where id=$1",
      [history],
    ),
    false,
  );
  await asUser(null);
  assert.equal(
    await scalar<boolean>(
      "select seeking_brand_info from public.search_shops() where id=$1",
      [shop],
    ),
    true,
  );
  await asUser(alice);
  await db.query("select public.save_master('shop',$1,$2,'読みを確認')", [
    shop,
    JSON.stringify({ name_kana: "てすとさかや" }),
  ]);
  assert.equal(
    await scalar<boolean>(
      "select seeking_brand_info from public.shops where id=$1",
      [shop],
    ),
    true,
  );
  await asUser(admin);
  await db.query("select public.save_master('shop',$1,$2)", [
    shop,
    JSON.stringify({ seeking_brand_info: false }),
  ]);
  assert.equal(
    await scalar<boolean>(
      "select seeking_brand_info from public.shops where id=$1",
      [shop],
    ),
    false,
  );
  await db.query("select public.restore_history($1)", [history]);
  assert.equal(
    await scalar<boolean>(
      "select seeking_brand_info from public.shops where id=$1",
      [shop],
    ),
    true,
  );
  await db.query("select public.save_master('shop',$1,$2)", [
    shop,
    JSON.stringify({ seeking_brand_info: false }),
  ]);
});
test("Google metadata cannot promote users; email remains in auth; raw writes denied", async () => {
  await db.exec("reset role");
  assert.equal(
    await scalar<boolean>(
      "select exists(select 1 from information_schema.columns where table_schema='public' and table_name='users' and column_name='email')",
    ),
    false,
  );
  assert.equal(
    await scalar("select email from auth.users where id=$1", [alice]),
    "Alice@example.invalid",
  );
  await asUser(alice);
  assert.equal(await scalar<boolean>("select public.is_admin()"), false);
  await assert.rejects(db.query("select email from public.users"));
  await assert.rejects(
    db.query("update public.users set role='admin' where id=$1", [alice]),
  );
  await assert.rejects(
    db.query("insert into public.brands(name) values('不正')"),
  );
});
test("legacy brand request intake has been removed", async () => {
  await db.exec("reset role");
  assert.equal(
    await scalar<string | null>("select to_regclass('public.brand_requests')"),
    null,
  );
  assert.equal(
    await scalar<number>(
      "select count(*)::integer from pg_proc where pronamespace='public'::regnamespace and proname in ('submit_brand_request','review_brand_request')",
    ),
    0,
  );
});
test("the obsolete shop website field remains unavailable", async () => {
  await db.exec("reset role");
  assert.equal(
    await scalar<number>(
      "select count(*)::int from information_schema.columns where table_schema='public' and table_name='shops' and column_name='website_url'",
    ),
    0,
  );
  await asUser(alice);
  await assert.rejects(
    db.query("select public.save_master('shop',$1,$2)", [
      shop,
      JSON.stringify({ website_url: "https://example.com/" }),
    ]),
    /変更できない項目です: website_url/,
  );
});
test("shop editors can save external links and visitors can read them", async () => {
  const website = "https://example.com/shop";
  const onlineShop = "https://example.com/shop/orders";
  const socials = ["https://x.com/shop", "https://www.instagram.com/shop/"];
  await db.exec("begin");
  try {
    await asUser(alice);
    await db.query("select public.save_master('shop',$1,$2,$3)", [
      shop,
      JSON.stringify({
        official_website_url: website,
        online_shop_url: onlineShop,
        social_urls: socials,
      }),
      "公式サイトを確認",
    ]);
    await asUser(null);
    const { rows } = await db.query(
      "select official_website_url,online_shop_url,social_urls from public.shops where id=$1",
      [shop],
    );
    assert.deepEqual(rows[0], {
      official_website_url: website,
      online_shop_url: onlineShop,
      social_urls: socials,
    });
    await asUser(alice);
    await db.query("select public.save_master('shop',$1,$2,$3)", [
      shop,
      JSON.stringify({ online_shop_url: null, social_urls: [] }),
      "リンクを削除",
    ]);
    assert.deepEqual(
      await scalar<string[]>(
        "select social_urls from public.shops where id=$1",
        [shop],
      ),
      [],
    );
    assert.equal(
      await scalar<string | null>(
        "select online_shop_url from public.shops where id=$1",
        [shop],
      ),
      null,
    );
    assert.equal(
      await scalar(
        "select official_website_url from public.shops where id=$1",
        [shop],
      ),
      website,
    );
  } finally {
    await db.exec("rollback");
  }
  await asUser(alice);
  await assert.rejects(
    db.query("select public.save_master('shop',$1,$2,$3)", [
      shop,
      JSON.stringify({ online_shop_url: "javascript:alert(1)" }),
      "通販サイトを確認",
    ]),
    /shop_online_shop_url_valid/,
  );
  await assert.rejects(
    db.query("select public.save_master('shop',$1,$2,$3)", [
      shop,
      JSON.stringify({ social_urls: ["https://x.com.example.com/shop"] }),
      "リンクを確認",
    ]),
    /shop_social_urls_valid/,
  );
});
test("anonymous browsing allowed, posting and master changes denied", async () => {
  await asUser(null);
  assert.equal(
    await scalar<number>("select count(*)::int from public.shops"),
    1,
  );
  await assert.rejects(
    db.query("select public.post_sighting($1,$2,'2026-01-02',null)", [
      shop,
      brand,
    ]),
  );
  await assert.rejects(
    db.query("select public.save_master('brand',null,'{\"name\":\"不正\"}')"),
  );
});
test("anonymous sessions can report availability, but cannot edit masters", async () => {
  await asUser(guest);
  await db.query(
    "select public.set_shop_brand_status($1,$2,'available','店頭で確認')",
    [shop, otherBrand],
  );
  assert.equal(
    await scalar<number>(
      "select count(*)::int from public.sightings s join public.shop_brands sb on sb.id=s.shop_brand_id where sb.shop_id=$1 and sb.brand_id=$2",
      [shop, otherBrand],
    ),
    0,
  );
  await db.query(
    "select public.set_shop_brand_status($1,$2,'unavailable','店頭で確認')",
    [shop, otherBrand],
  );
  assert.equal(
    await scalar(
      "select status from public.shop_brands where shop_id=$1 and brand_id=$2",
      [shop, otherBrand],
    ),
    "unavailable",
  );
  await assert.rejects(
    db.query("select public.save_master('shop',null,'{\"name\":\"不正\"}')"),
  );
});
test("anonymous comments enforce a per-shop and a site-wide quota without limiting signed-in users", async () => {
  const post = (shopId: string) =>
    scalar<string>("select public.post_shop_comment($1,'テストコメント')", [
      shopId,
    ]);
  const rateLimited = (maxSeconds: number) => (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /^あと\d+秒で投稿できます。$/);
    const { code, detail } = error as Error & { code: string; detail: string };
    assert.equal(code, "PT429");
    assert.ok(Number(detail) > 0 && Number(detail) <= maxSeconds);
    return true;
  };

  await db.exec("begin");
  try {
    await asUser(null);
    await db.exec("savepoint unauthenticated");
    await assert.rejects(post(shop), { code: "42501" });
    await db.exec("rollback to savepoint unauthenticated");

    await asUser(guest);
    const first = await post(shop);
    await asUser(null);
    assert.equal(
      await scalar(
        "select user_name from public.latest_shop_comments(array[$1::uuid])",
        [shop],
      ),
      "匿名",
    );
    await asUser(admin);
    await db.query(
      "select public.edit_shop_comment($1,'テストコメント',true)",
      [first],
    );
    await asUser(guest);
    await db.exec("savepoint shop_limit");
    await assert.rejects(post(shop), rateLimited(30));
    await db.exec("rollback to savepoint shop_limit");

    await db.exec("reset role");
    await db.query(
      "update public.shop_comments set created_at=now()-interval '31 seconds' where id=$1",
      [first],
    );
    const { rows: otherShops } = await db.query<{ id: string }>(
      "insert into public.shops(name,name_kana,prefecture,city,latitude,longitude) select '制限テスト'||n,'せいげんてすと'||n,'東京都','新宿区',35.68,139.76 from generate_series(1,4) n returning id",
    );

    await asUser(guest);
    await post(shop);
    for (const { id } of otherShops.slice(0, 3)) await post(id);
    await db.exec("savepoint site_limit");
    await assert.rejects(post(otherShops[3].id), rateLimited(600));
    await db.exec("rollback to savepoint site_limit");

    await db.exec("reset role");
    await db.query(
      "update public.shop_comments set created_at=now()-interval '10 minutes 1 second' where id=$1",
      [first],
    );
    await asUser(guest);
    await post(otherShops[3].id);

    await asUser(alice);
    await post(shop);
    await post(shop);
  } finally {
    await db.exec("rollback");
  }
});
test("signed-in users can only update brand and brewery kana through the public kana action", async () => {
  await asUser(null);
  await assert.rejects(
    db.query("select public.update_master_kana('brand',$1,'みっつめ','不正')", [
      thirdBrand,
    ]),
  );
  await asUser(guest);
  await assert.rejects(
    db.query("select public.update_master_kana('brand',$1,'みっつめ','不正')", [
      thirdBrand,
    ]),
    /ログインしてください/,
  );

  await asUser(alice);
  await assert.rejects(
    db.query("select public.update_master_kana('brand',$1,'みっつめ',null)", [
      thirdBrand,
    ]),
    /変更理由を入力してください/,
  );
  await assert.rejects(
    db.query(
      "select public.update_master_kana('brand',$1,'みっつめ','あああ')",
      [thirdBrand],
    ),
    /同じ文字の繰り返し/,
  );
  assert.equal(
    await scalar(
      "select public.update_master_kana('brand',$1,'  みっつめのしけんしゅ  ','読みを確認')",
      [thirdBrand],
    ),
    thirdBrand,
  );
  assert.equal(
    await scalar("select name_kana from public.brands where id=$1", [
      thirdBrand,
    ]),
    "みっつめのしけんしゅ",
  );
  assert.equal(
    await scalar(
      "select reason from public.change_histories where entity_id=$1 order by created_at desc limit 1",
      [thirdBrand],
    ),
    "読みを確認",
  );

  await asUser(bob);
  await db.query(
    "select public.update_master_kana('brewery',$1,'しけんしゅぞう','読みを確認')",
    [brewery],
  );
  await assert.rejects(
    db.query("select public.update_master_kana('shop',$1,'てすと','不正')", [
      shop,
    ]),
    /かなを編集できるのは銘柄と酒蔵のみです/,
  );

  await asUser(admin);
  assert.equal(
    await scalar(
      "select public.update_master_kana('brewery',$1,'しけんしゅぞう',null)",
      [brewery],
    ),
    brewery,
  );
});
test("brand applications are public, immediately attach to a shop, and can be approved", async () => {
  await asUser(guest);
  const pendingBrand = await scalar(
    "select public.submit_brand_application('申請中の酒','申請酒造','店頭で確認',$1)",
    [shop],
  );
  assert.equal(
    await scalar("select registration_status from public.brands where id=$1", [
      pendingBrand,
    ]),
    "pending",
  );
  assert.equal(
    await scalar(
      "select status from public.shop_brands where shop_id=$1 and brand_id=$2",
      [shop, pendingBrand],
    ),
    "available",
  );
  assert.equal(
    await scalar(
      "select reason from public.brand_applications where brand_id=$1",
      [pendingBrand],
    ),
    "店頭で確認",
  );

  await asUser(null);
  assert.equal(
    await scalar(
      "select requested_brewery_name from public.brands where id=$1",
      [pendingBrand],
    ),
    "申請酒造",
  );
  await assert.rejects(
    db.query("select reason from public.brand_applications where brand_id=$1", [
      pendingBrand,
    ]),
  );

  await asUser(admin);
  await assert.rejects(
    db.query("select public.review_brand_application($1,'approve',null)", [
      pendingBrand,
    ]),
    /先に酒蔵を登録するか、既存酒蔵を選択してください/,
  );
  assert.equal(
    await scalar(
      "select public.review_brand_application($1,'register_brewery',null,null,'申請酒造','しんせいしゅぞう','山形県','https://example.com/brewery')",
      [pendingBrand],
    ),
    pendingBrand,
  );
  assert.deepEqual(
    (
      await db.query(
        "select b.registration_status,w.name as brewery_name,w.name_kana as brewery_name_kana,w.prefecture,w.website_url,b.registered_at is not null as registered from public.brands b join public.breweries w on w.id=b.brewery_id where b.id=$1",
        [pendingBrand],
      )
    ).rows,
    [
      {
        registration_status: "pending",
        brewery_name: "申請酒造",
        brewery_name_kana: "しんせいしゅぞう",
        prefecture: "山形県",
        website_url: "https://example.com/brewery",
        registered: false,
      },
    ],
  );
  assert.equal(
    await scalar("select public.review_brand_application($1,'approve',null)", [
      pendingBrand,
    ]),
    pendingBrand,
  );
  assert.deepEqual(
    (
      await db.query(
        "select b.registration_status,w.name as brewery_name,w.name_kana as brewery_name_kana,w.prefecture,w.website_url,b.registered_at is not null as registered from public.brands b join public.breweries w on w.id=b.brewery_id where b.id=$1",
        [pendingBrand],
      )
    ).rows,
    [
      {
        registration_status: "approved",
        brewery_name: "申請酒造",
        brewery_name_kana: "しんせいしゅぞう",
        prefecture: "山形県",
        website_url: "https://example.com/brewery",
        registered: true,
      },
    ],
  );
  await db.query(
    "select public.set_shop_brand_status($1,$2,'incorrect','テスト後に無効化')",
    [shop, pendingBrand],
  );
  await db.query(
    "select public.save_master('brand',$1,'{\"is_active\":false}','テスト後に無効化')",
    [pendingBrand],
  );
});
test("saving an application also approves the edited name, kana and brewery atomically", async () => {
  await asUser(bob);
  const pendingId = await scalar(
    "select public.submit_brand_application('一括承認前の酒','入力された酒蔵','店頭で確認',$1)",
    [shop],
  );
  const data = {
    name: "一括承認後の酒",
    name_kana: "いっかつしょうにん",
    brewery_id: brewery,
    is_active: true,
  };
  await asUser(admin);
  assert.equal(
    await scalar(
      "select public.save_and_approve_brand_application($1,$2,'表記と酒蔵を確認')",
      [pendingId, JSON.stringify(data)],
    ),
    pendingId,
  );
  assert.deepEqual(
    (
      await db.query(
        "select b.name,b.name_kana,b.brewery_id,b.registration_status,b.registered_at is not null as registered,a.resolution,a.reviewed_by from public.brands b join public.brand_applications a on a.brand_id=b.id where b.id=$1",
        [pendingId],
      )
    ).rows,
    [
      {
        name: data.name,
        name_kana: data.name_kana,
        brewery_id: brewery,
        registration_status: "approved",
        registered: true,
        resolution: "approved",
        reviewed_by: admin,
      },
    ],
  );
  await assert.rejects(
    db.query("select public.save_and_approve_brand_application($1,$2)", [
      pendingId,
      JSON.stringify({ ...data, name: "再承認で書き換え" }),
    ]),
    /有効な申請中/,
  );
  assert.equal(
    await scalar("select name from public.brands where id=$1", [pendingId]),
    data.name,
  );
  await db.query(
    "select public.set_shop_brand_status($1,$2,'incorrect','テスト後に無効化')",
    [shop, pendingId],
  );
  await db.query(
    "select public.save_master('brand',$1,'{\"is_active\":false}')",
    [pendingId],
  );
});

test("failed approval rolls back edited fields and history, and only administrators can approve", async () => {
  await asUser(bob);
  const pendingId = await scalar(
    "select public.submit_brand_application('一括承認失敗前の酒','未確定の酒蔵','店頭で確認',$1)",
    [shop],
  );
  const data = {
    name: "試験の酒",
    name_kana: "書き換えてはいけない",
    brewery_id: brewery,
    is_active: true,
  };
  await assert.rejects(
    db.query("select public.save_and_approve_brand_application($1,$2)", [
      pendingId,
      JSON.stringify(data),
    ]),
    /管理者のみ承認/,
  );
  await asUser(guest);
  await assert.rejects(
    db.query("select public.save_and_approve_brand_application($1,$2)", [
      pendingId,
      JSON.stringify(data),
    ]),
    /管理者のみ承認/,
  );
  await asUser(null);
  await assert.rejects(
    db.query("select public.save_and_approve_brand_application($1,$2)", [
      pendingId,
      JSON.stringify(data),
    ]),
  );
  await asUser(admin);
  const historyCount = await scalar<number>(
    "select count(*)::integer from public.change_histories where entity_id=$1",
    [pendingId],
  );
  await assert.rejects(
    db.query("select public.save_and_approve_brand_application($1,$2)", [
      pendingId,
      JSON.stringify(data),
    ]),
    /同じ銘柄が登録済み/,
  );
  await assert.rejects(
    db.query("select public.save_and_approve_brand_application($1,$2)", [
      pendingId,
      JSON.stringify({ ...data, brewery_id: null }),
    ]),
    /酒蔵を選択/,
  );
  assert.deepEqual(
    (
      await db.query(
        "select b.name,b.name_kana,b.brewery_id,b.registration_status,b.registered_at,a.resolution from public.brands b join public.brand_applications a on a.brand_id=b.id where b.id=$1",
        [pendingId],
      )
    ).rows,
    [
      {
        name: "一括承認失敗前の酒",
        name_kana: null,
        brewery_id: null,
        registration_status: "pending",
        registered_at: null,
        resolution: "pending",
      },
    ],
  );
  assert.equal(
    await scalar<number>(
      "select count(*)::integer from public.change_histories where entity_id=$1",
      [pendingId],
    ),
    historyCount,
  );
  await db.query("select public.review_brand_application($1,'reject')", [
    pendingId,
  ]);
});

test("brand applications retain kana and an existing brewery selection", async () => {
  await asUser(bob);
  const pendingBrand = await scalar(
    "select public.submit_brand_application_v2('かな申請の酒','かな しんせいのさけ',$1,'未使用の酒蔵名','候補を選択',$2)",
    [brewery, shop],
  );
  assert.deepEqual(
    (
      await db.query(
        "select name_kana,brewery_id,requested_brewery_name from public.brands where id=$1",
        [pendingBrand],
      )
    ).rows,
    [
      {
        name_kana: "かな しんせいのさけ",
        brewery_id: brewery,
        requested_brewery_name: null,
      },
    ],
  );

  await asUser(admin);
  await db.query("select public.review_brand_application($1,'approve',null)", [
    pendingBrand,
  ]);
  assert.deepEqual(
    (
      await db.query(
        "select name_kana,brewery_id,requested_brewery_name from public.brands where id=$1",
        [pendingBrand],
      )
    ).rows,
    [
      {
        name_kana: "かな しんせいのさけ",
        brewery_id: brewery,
        requested_brewery_name: null,
      },
    ],
  );
  await db.query(
    "select public.set_shop_brand_status($1,$2,'incorrect','テスト後に無効化')",
    [shop, pendingBrand],
  );
  await db.query(
    "select public.save_master('brand',$1,'{\"is_active\":false}','テスト後に無効化')",
    [pendingBrand],
  );
});
test("admin can resolve a typed brewery name to an existing brewery", async () => {
  await asUser(bob);
  const pendingBrand = await scalar(
    "select public.submit_brand_application('既存酒蔵選択酒','入力された別の酒蔵名','既存酒蔵へ紐付け',$1)",
    [shop],
  );
  await asUser(admin);
  assert.equal(
    await scalar(
      "select public.review_brand_application($1,'approve',null,$2)",
      [pendingBrand, brewery],
    ),
    pendingBrand,
  );
  assert.deepEqual(
    (
      await db.query(
        "select brewery_id,requested_brewery_name,registration_status from public.brands where id=$1",
        [pendingBrand],
      )
    ).rows,
    [
      {
        brewery_id: brewery,
        requested_brewery_name: null,
        registration_status: "approved",
      },
    ],
  );
  await db.query(
    "select public.set_shop_brand_status($1,$2,'incorrect','テスト後に無効化')",
    [shop, pendingBrand],
  );
  await db.query(
    "select public.save_master('brand',$1,'{\"is_active\":false}','テスト後に無効化')",
    [pendingBrand],
  );
});
test("admin can merge a pending brand while retaining its shop relation", async () => {
  await asUser(bob);
  const pendingBrand = await scalar(
    "select public.submit_brand_application('別表記の試験酒','試験酒造','既存銘柄かもしれない',$1)",
    [shop],
  );
  await asUser(admin);
  assert.equal(
    await scalar("select public.review_brand_application($1,'merge',$2)", [
      pendingBrand,
      otherBrand,
    ]),
    otherBrand,
  );
  assert.deepEqual(
    (
      await db.query(
        "select registration_status,is_active,merged_into_brand_id from public.brands where id=$1",
        [pendingBrand],
      )
    ).rows,
    [
      {
        registration_status: "merged",
        is_active: false,
        merged_into_brand_id: otherBrand,
      },
    ],
  );
  assert.equal(
    await scalar<number>(
      "select count(*)::integer from public.shop_brands where shop_id=$1 and brand_id=$2",
      [shop, otherBrand],
    ),
    1,
  );
  assert.equal(
    await scalar(
      "select status from public.shop_brands where shop_id=$1 and brand_id=$2",
      [shop, otherBrand],
    ),
    "available",
  );
  await db.query(
    "select public.set_shop_brand_status($1,$2,'unavailable','テスト状態を復元')",
    [shop, otherBrand],
  );
});
test("admin can merge an approved brand from the brand status workflow", async () => {
  await db.exec("reset role");
  const registeredSource = await scalar(
    "insert into public.brands(name,source,source_id) values('登録済みの別表記','sakenowa','brand-approved-merge') returning id",
  );
  await db.query(
    "insert into public.shop_brands(shop_id,brand_id,created_by,status,is_active,first_seen_at,last_seen_at) values($1,$2,$3,'available',true,'2026-10-01','2026-10-01')",
    [shop, registeredSource, admin],
  );

  await asUser(admin);
  assert.equal(
    await scalar("select public.review_brand_application($1,'merge',$2)", [
      registeredSource,
      otherBrand,
    ]),
    otherBrand,
  );
  assert.deepEqual(
    (
      await db.query(
        "select registration_status,is_active,merged_into_brand_id from public.brands where id=$1",
        [registeredSource],
      )
    ).rows,
    [
      {
        registration_status: "merged",
        is_active: false,
        merged_into_brand_id: otherBrand,
      },
    ],
  );
  assert.equal(
    await scalar<number>(
      "select count(*)::integer from public.shop_brands where shop_id=$1 and brand_id=$2",
      [shop, otherBrand],
    ),
    1,
  );
  assert.equal(
    await scalar(
      "select status from public.shop_brands where shop_id=$1 and brand_id=$2",
      [shop, otherBrand],
    ),
    "available",
  );
});
test("signed-in users can restore only the kana from the latest matching history", async () => {
  await db.exec("reset role");
  const kanaBrand = await scalar(
    "insert into public.brands(name,name_kana,source,source_id) values('かな復元酒','もとのかな','sakenowa','kana-restore') returning id",
  );
  await asUser(alice);
  await db.query(
    "select public.update_master_kana('brand',$1,'あとのかな','読みを修正')",
    [kanaBrand],
  );
  const historyId = await scalar(
    "select id from public.change_histories where entity_type='brand' and entity_id=$1 order by created_at desc limit 1",
    [kanaBrand],
  );
  await asUser(bob);
  assert.equal(
    await scalar("select public.restore_master_kana($1)", [historyId]),
    kanaBrand,
  );
  assert.equal(
    await scalar("select name_kana from public.brands where id=$1", [
      kanaBrand,
    ]),
    "もとのかな",
  );
  await assert.rejects(
    db.query("select public.restore_master_kana($1)", [historyId]),
    /この後にかなが変更されています/,
  );
});
test("latest shop comments are returned once per shop and omit deleted comments", async () => {
  await asUser(alice);
  const first = await scalar(
    "select public.post_shop_comment($1,'最初のコメント')",
    [shop],
  );
  await asUser(bob);
  const latest = await scalar(
    "select public.post_shop_comment($1,'最新のコメント')",
    [shop],
  );
  await db.exec("reset role");
  await db.query(
    "update public.shop_comments set created_at=case when id=$1 then now()-interval '1 day' else now() end where id in ($1,$2)",
    [first, latest],
  );
  await asUser(null);
  assert.deepEqual(
    (
      await db.query(
        "select comment,user_name,comment_count::int from public.latest_shop_comments(array[$1::uuid])",
        [shop],
      )
    ).rows,
    [{ comment: "最新のコメント", user_name: "Bob", comment_count: 2 }],
  );
  await asUser(bob);
  await db.query("select public.edit_shop_comment($1,'最新のコメント',true)", [
    latest,
  ]);
  await asUser(null);
  assert.deepEqual(
    (
      await db.query(
        "select comment,user_name,comment_count::int from public.latest_shop_comments(array[$1::uuid])",
        [shop],
      )
    ).rows,
    [{ comment: "最初のコメント", user_name: "Alice", comment_count: 1 }],
  );
});
test("display names remain custom after provider metadata refresh", async () => {
  await asUser(alice);
  assert.equal(
    await scalar("select public.update_display_name('  好みの名前  ')"),
    "好みの名前",
  );
  await db.exec("reset role");
  await db.query(
    'update auth.users set raw_user_meta_data=\'{"full_name":"Provider Name"}\' where id=$1',
    [alice],
  );
  assert.equal(
    await scalar("select name from public.users where id=$1", [alice]),
    "好みの名前",
  );
});
test("admins can create local brewery and brand masters", async () => {
  await asUser(admin);
  const localBrewery = await scalar(
    "select public.save_master('brewery',null,$1)",
    [
      JSON.stringify({
        name: "ローカル酒造",
        name_kana: "ろーかるしゅぞう",
        prefecture: "長野県",
      }),
    ],
  );
  const localBrand = await scalar(
    "select public.save_master('brand',null,$1)",
    [
      JSON.stringify({
        name: "ローカル銘柄",
        name_kana: "ろーかるめいがら",
        brewery_id: localBrewery,
      }),
    ],
  );
  assert.equal(
    await scalar("select name from public.breweries where id=$1", [
      localBrewery,
    ]),
    "ローカル酒造",
  );
  assert.equal(
    await scalar("select brewery_id from public.brands where id=$1", [
      localBrand,
    ]),
    localBrewery,
  );
  await asUser(alice);
  await assert.rejects(
    db.query("select public.save_master('brand',null,$1)", [
      JSON.stringify({ name: "利用者作成銘柄" }),
    ]),
  );
});
test("posting creates relation atomically, out-of-order posts aggregate min/max without duplicates", async () => {
  await asUser(alice);
  sighting = await scalar(
    "select public.post_sighting($1,$2,'2026-01-10','発見しました')",
    [shop, brand],
  );
  await db.query("select public.post_sighting($1,$2,'2026-01-02',null)", [
    shop,
    brand,
  ]);
  await db.query("select public.post_sighting($1,$2,'2026-01-20',null)", [
    shop,
    brand,
  ]);
  const { rows } = await db.query<{
    first: string;
    last: string;
    count: number;
  }>(
    "select min(first_seen_at)::text first,max(last_seen_at)::text last,count(*)::int count from public.shop_brands where shop_id=$1 and brand_id=$2",
    [shop, brand],
  );
  assert.deepEqual(rows[0], {
    first: "2026-01-02",
    last: "2026-01-20",
    count: 1,
  });
});
test("shop brand previews return the total with only the requested top rows", async () => {
  await db.exec("reset role");
  await db.query(
    "update public.shop_brands set is_active=true,status='available' where shop_id=$1 and brand_id=$2",
    [shop, otherBrand],
  );
  await asUser(alice);
  const { rows } = await db.query<{
    shop_id: string;
    total: bigint;
    brand_id: string;
    brand_name: string;
  }>(
    "select shop_id,total,brand_id,brand_name from public.shop_brand_previews(array[$1]::uuid[],1)",
    [shop],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].shop_id, shop);
  assert.equal(Number(rows[0].total), 1);
  assert.equal(rows[0].brand_id, brand);
  assert.equal(rows[0].brand_name, "試験の酒");
  await db.exec("reset role");
  await db.query(
    "update public.shop_brands set is_active=false,status='unavailable' where shop_id=$1 and brand_id=$2",
    [shop, otherBrand],
  );
});
test("shop and brewery registration save custom icons atomically", async () => {
  await db.exec("reset role; begin");
  try {
    const image = "https://example.com/new-place.png";
    const newShop = {
      name: "新規アイコン検証酒店",
      name_kana: "しんきあいこんけんしょうさけてん",
      prefecture: "東京都",
      city: "千代田区",
      latitude: 35.68,
      longitude: 139.76,
    };
    const newBrewery = { name: "新規アイコン検証酒造" };
    await asUser(admin);
    for (const [type, data, table] of [
      ["shop", newShop, "shops"],
      ["brewery", newBrewery, "breweries"],
    ] as const) {
      const sql = `select public.save_${type}_with_icon(null,$1,null,$2)`;
      await db.exec("savepoint invalid_new_icon");
      await assert.rejects(
        db.query(sql, [data, "http://example.com/logo.png"]),
        /check constraint/,
      );
      await db.exec("rollback to savepoint invalid_new_icon");
      assert.equal(
        await scalar<number>(
          `select count(*)::int from public.${table} where name=$1`,
          [data.name],
        ),
        0,
      );
      const id = await scalar(sql, [data, image]);
      assert.equal(
        await scalar(
          `select image_url from public.${type}_icons where ${type}_id=$1 and use_image_url`,
          [id],
        ),
        image,
      );
    }
  } finally {
    await db.exec("rollback");
  }
});

test("shop URL icons follow the public setting and can switch back to Instagram", async () => {
  await db.exec("reset role; begin");
  try {
    const url = "https://example.com/shop.png";
    const instagram = "https://scontent.cdninstagram.com/shop.jpg";
    const saveIcon = (image: string | null) =>
      scalar("select public.save_shop_with_icon($1,$2,null,$3)", [
        shop,
        { name: "アイコン検証酒店" },
        image,
      ]);
    const directoryEntry = async () =>
      (
        await db.query<{
          name: string;
          icon: { image_url: string; use_image_url: boolean } | null;
          instagram_profile: { image_url: string } | null;
        }>(
          "select name,icon,instagram_profile from public.shop_directory() where id=$1",
          [shop],
        )
      ).rows[0];
    await db.query(
      "insert into public.shop_instagram_profiles(shop_id,username,image_url) values($1,'test_shop',$2) on conflict (shop_id) do update set image_url=excluded.image_url",
      [shop, instagram],
    );
    await asUser(alice);
    await db.exec("savepoint shop_icon_permission");
    await assert.rejects(saveIcon(url), /admin required/);
    await db.exec("rollback to savepoint shop_icon_permission");

    await asUser(admin);
    await db.exec(
      "update public.instagram_profile_settings set show_publicly=false",
    );
    assert.equal(await saveIcon(url), shop);
    assert.deepEqual((await directoryEntry()).icon, {
      image_url: url,
      use_image_url: true,
    });
    await asUser(null);
    assert.equal((await directoryEntry()).icon, null);
    await asUser(admin);
    await db.exec(
      "update public.instagram_profile_settings set show_publicly=true",
    );
    await asUser(null);
    assert.equal((await directoryEntry()).name, "アイコン検証酒店");
    assert.equal((await directoryEntry()).icon?.image_url, url);

    await asUser(admin);
    assert.equal(await saveIcon(null), shop);
    assert.deepEqual((await directoryEntry()).icon, {
      image_url: url,
      use_image_url: false,
    });
    await asUser(null);
    const entry = await directoryEntry();
    assert.equal(entry.icon, null);
    assert.equal(entry.instagram_profile?.image_url, instagram);
  } finally {
    await db.exec("rollback");
  }
});

test("brewery URL icons follow the public setting and remain visible to admins", async () => {
  await db.exec("reset role");
  await db.exec("begin");
  try {
    const image = "https://example.com/logo.png";
    await db.exec("savepoint icon_permission");
    await asUser(alice);
    await assert.rejects(
      db.query("select public.save_brewery_icon($1,$2)", [brewery, image]),
      /admin required/,
    );
    await db.exec("rollback to savepoint icon_permission");
    await asUser(admin);
    assert.equal(
      await scalar<boolean>("select public.save_brewery_icon($1,$2)", [
        brewery,
        image,
      ]),
      true,
    );
    await db.query(
      "update public.instagram_profile_settings set show_publicly=false",
    );
    await asUser(null);
    assert.equal(
      await scalar<number>("select count(*)::int from public.brewery_icons"),
      0,
    );
    await asUser(alice);
    assert.equal(
      await scalar<number>("select count(*)::int from public.brewery_icons"),
      0,
    );
    await asUser(admin);
    assert.equal(
      await scalar("select image_url from public.brewery_icons"),
      image,
    );
    await db.query(
      "update public.instagram_profile_settings set show_publicly=true",
    );
    await asUser(null);
    assert.equal(
      await scalar("select image_url from public.brewery_icons"),
      image,
    );
    await asUser(admin);
    await db.exec("savepoint invalid_brewery_save");
    await assert.rejects(
      db.query("select public.save_brewery_with_icon($1,$2,null,$3)", [
        brewery,
        { unsupported: true },
        "https://example.com/changed.png",
      ]),
      /変更できない項目/,
    );
    await db.exec("rollback to savepoint invalid_brewery_save");
    assert.equal(
      await scalar("select image_url from public.brewery_icons"),
      image,
    );
    const updatedName = "アイコン変更テスト酒造";
    assert.equal(
      await scalar("select public.save_brewery_with_icon($1,$2,null,null)", [
        brewery,
        { name: updatedName },
      ]),
      brewery,
    );
    assert.equal(
      await scalar("select name from public.breweries where id=$1", [brewery]),
      updatedName,
    );
    assert.equal(
      await scalar("select image_url from public.brewery_icons"),
      image,
    );
    await asUser(null);
    assert.equal(
      await scalar<number>("select count(*)::int from public.brewery_icons"),
      0,
    );
  } finally {
    await db.exec("rollback");
    await db.exec("reset role");
  }
});

test("regional preview selection and expanded ordering use the same priorities", async () => {
  await db.exec("reset role");
  await db.exec("begin");
  try {
    const rankingShop = await scalar(
      "insert into public.shops(name,name_kana,prefecture,city,latitude,longitude) values('ランキング試験店','らんきんぐしけんてん','東京都','千代田区',35.6,139.7) returning id",
    );
    const fixtures: Brand[] = [];
    for (const [name, kana, rank, areaRank] of [
      ["地域の酒", "な", null, 1],
      ["取扱店の多い地域の酒", "ら", null, 1],
      ["未ランクの酒", "ハ", null, null],
      ["全国二十位", "あ", 20, 2],
      ["全国三位", "わ", 3, null],
      ["未ランクの先頭", "ア", null, null],
    ] as const) {
      const id = await scalar(
        "insert into public.brands(name,name_kana,brewery_id,sakenowa_rank,sakenowa_area_rank,sakenowa_area_name) values($1,$2,$3,$4,$5,'北海道') returning id",
        [name, kana, brewery, rank, areaRank],
      );
      fixtures.push({
        id,
        name,
        name_kana: kana,
        brewery_id: brewery,
        sakenowa_rank: rank,
        sakenowa_area_rank: areaRank,
      });
      await db.query(
        "insert into public.shop_brands(shop_id,brand_id,status) values($1,$2,'available')",
        [rankingShop, id],
      );
    }
    const moreCarriedUnranked = fixtures[2].id;
    const lessCarried = fixtures[0].id;
    const moreCarried = fixtures[1].id;
    await db.query(
      "insert into public.shop_brands(shop_id,brand_id,status) values($1,$2,'available'),($1,$3,'unavailable'),($1,$4,'available')",
      [shop, moreCarried, lessCarried, moreCarriedUnranked],
    );
    await asUser(null);
    const { rows } = await db.query<{
      brand_id: string;
      sakenowa_area_rank: number | null;
      registration_status: string;
    }>("select * from public.shop_brand_previews(array[$1]::uuid[],20)", [
      rankingShop,
    ]);
    assert.deepEqual(
      rows.map((r) => r.brand_id),
      fixtures
        .sort((a, b) =>
          compareShopBrands(a, b, {
            [moreCarried]: 2,
            [lessCarried]: 1,
            [moreCarriedUnranked]: 2,
          }),
        )
        .map((b) => b.id),
    );
    assert.deepEqual(
      rows.map((r) => r.registration_status),
      Array(6).fill("approved"),
    );
    assert.equal(rows[2].sakenowa_area_rank, 1);
    assert.equal(rows[2].brand_id, moreCarried);
    assert.equal(rows[4].brand_id, moreCarriedUnranked);
    assert.deepEqual(
      await scalar(
        "select public.brand_carrying_shop_counts(array[$1,$2,$3]::uuid[])",
        [moreCarried, lessCarried, moreCarriedUnranked],
      ),
      { [moreCarried]: 2, [lessCarried]: 1, [moreCarriedUnranked]: 2 },
    );
    const top = await db.query<{ brand_id: string }>(
      "select * from public.shop_brand_previews(array[$1]::uuid[],3)",
      [rankingShop],
    );
    assert.deepEqual(
      top.rows.map((r) => r.brand_id),
      rows.slice(0, 3).map((r) => r.brand_id),
    );
  } finally {
    await db.exec("rollback");
    await db.exec("reset role");
  }
});
test("directory popularity counts each active carrying shop once for an unranked brewery", async () => {
  await db.exec("reset role; begin");
  try {
    const directoryBrewery = await scalar(
      "insert into public.breweries(name) values('一覧集計試験蔵') returning id",
    );
    const [first, second] = (
      await db.query<{ id: string }>(
        "insert into public.brands(name,brewery_id) values('一覧集計一',$1),('一覧集計二',$1) returning id",
        [directoryBrewery],
      )
    ).rows;
    const inactiveShop = await scalar(
      "insert into public.shops(name,name_kana,prefecture,city,latitude,longitude) values('一覧集計休止店','いちらんしゅうけいきゅうしてん','東京都','千代田区',35.6,139.7) returning id",
    );
    await db.query(
      "insert into public.shop_brands(shop_id,brand_id,status) values($1,$2,'available'),($1,$3,'available'),($4,$2,'available')",
      [shop, first.id, second.id, inactiveShop],
    );
    await db.query("update public.shops set is_active=false where id=$1", [
      inactiveShop,
    ]);
    await asUser(null);
    const totals = (type: string) =>
      scalar<{
        brand_counts: Record<string, number>;
        brewery_counts: Record<string, number>;
      }>("select public.directory_ranking_shop_counts($1)", [type]);
    assert.equal((await totals("brewery")).brewery_counts[directoryBrewery], 1);
    assert.equal((await totals("brand")).brand_counts[first.id], 1);

    await db.exec("reset role");
    await db.query("update public.brands set sakenowa_rank=100 where id=$1", [
      first.id,
    ]);
    await asUser(null);
    const ranked = await totals("brewery");
    assert.equal(ranked.brewery_counts[directoryBrewery], undefined);
    assert.equal(ranked.brand_counts[first.id], 1);
  } finally {
    await db.exec("rollback; reset role");
  }
});

test("shop brand totals include requested shops with no active brands", async () => {
  await db.exec("reset role");
  const emptyShop = await scalar(
    "insert into public.shops(name,name_kana,latitude,longitude) values('銘柄なし酒店','めいがらなしさけてん',35.6,139.7) returning id",
  );
  await asUser(alice);
  const { rows } = await db.query<{ shop_id: string; total: bigint }>(
    "select * from public.shop_brand_totals(array[$1,$2]::uuid[]) order by shop_id",
    [shop, emptyShop],
  );
  assert.deepEqual(
    new Map(rows.map((row) => [row.shop_id, Number(row.total)])),
    new Map([
      [shop, 1],
      [emptyShop, 0],
    ]),
  );
});
test("invalid sighting rolls back relation and audit history", async () => {
  await asUser(alice);
  const count = await scalar<number>(
    "select count(*)::int from public.change_histories",
  );
  const relationCount = await scalar<number>(
    "select count(*)::int from public.shop_brands where brand_id=$1",
    [otherBrand],
  );
  await assert.rejects(
    db.query("select public.post_sighting($1,$2,'2026-01-10',$3)", [
      shop,
      otherBrand,
      "x".repeat(1001),
    ]),
  );
  assert.equal(
    await scalar<number>(
      "select count(*)::int from public.shop_brands where brand_id=$1",
      [otherBrand],
    ),
    relationCount,
  );
  assert.equal(
    await scalar("select status from public.shop_brands where brand_id=$1", [
      otherBrand,
    ]),
    "unavailable",
  );
  assert.equal(
    await scalar<number>("select count(*)::int from public.change_histories"),
    count,
  );
  await assert.rejects(
    db.query("select public.post_sighting($1,$2,'2999-01-01',null)", [
      shop,
      brand,
    ]),
  );
});
test("brand, kana, brewery and shop search; bounds and brand filters", async () => {
  await asUser(guest);
  const searchablePendingBrand = await scalar(
    "select public.submit_brand_application('検索中の申請','検索用酒造',null,$1)",
    [shop],
  );
  const kanaVariantBrand = await scalar(
    "select public.submit_brand_application_v2('づ検索銘柄','つづきのさけとちぢき',null,'検索用酒造','かな検索の確認',$1)",
    [shop],
  );
  await asUser(null);
  assert.equal(
    (await db.query("select * from public.search_brands('しけんしゅぞう')"))
      .rows.length,
    1,
  );
  assert.equal(
    (
      await db.query<{ name: string }>(
        "select name from public.search_brands('つずきのさけ')",
      )
    ).rows.some(({ name }) => name === "づ検索銘柄"),
    true,
  );
  assert.equal(
    (
      await db.query<{ name: string }>(
        "select name from public.search_brands('ちじき')",
      )
    ).rows.some(({ name }) => name === "づ検索銘柄"),
    true,
  );
  assert.equal(
    (
      await db.query<{ name: string }>(
        "select name from public.search_brands('ざく')",
      )
    ).rows.length,
    0,
  );
  assert.equal(
    (await db.query("select * from public.search_brands('しけんのさけ')")).rows
      .length,
    1,
  );
  assert.deepEqual(
    (
      await db.query<{ name: string; registration_status: string }>(
        "select name,registration_status from public.search_brands('検索中の申請')",
      )
    ).rows,
    [{ name: "検索中の申請", registration_status: "pending" }],
  );
  await asUser(admin);
  await db.query("select public.review_brand_application($1,'reject',null)", [
    searchablePendingBrand,
  ]);
  await db.query("select public.review_brand_application($1,'reject',null)", [
    kanaVariantBrand,
  ]);
  await asUser(null);
  assert.equal(
    (await db.query("select * from public.search_shops('てすと')")).rows.length,
    1,
  );
  assert.equal(
    (await db.query("select * from public.search_shops('', $1)", [brand])).rows
      .length,
    1,
  );
  assert.equal(
    (await db.query("select * from public.search_shops('', $1)", [otherBrand]))
      .rows.length,
    0,
  );
  assert.equal(
    (
      await db.query(
        "select * from public.search_shops('', null, 40, 41, 139, 140)",
      )
    ).rows.length,
    0,
  );
});
test("map search returns all matches beyond 1000 and respects bounds", async () => {
  await db.exec("reset role; begin");
  try {
    await db.exec(`
      insert into public.shops(name,name_kana,latitude,longitude)
      select '上限確認店' || n,'じょうげんかくにん',35,139
      from generate_series(1,200) n;
      insert into public.shops(name,name_kana,latitude,longitude,is_active)
      values ('上限確認店 範囲外','じょうげんかくにん',40,140,true),
             ('上限確認店 無効','じょうげんかくにん',35,139,false);
    `);
    const matchCount = () =>
      scalar<number>(
        "select count(*)::integer from public.search_shops('上限確認店',null,34,36,138,140)",
      );
    await asUser(null);
    assert.equal(await matchCount(), 200);
    await db.exec("reset role");
    await db.exec(`
      insert into public.shops(name,name_kana,latitude,longitude)
      values ('上限確認店201','じょうげんかくにん',35,139);
    `);
    await asUser(null);
    assert.equal(await matchCount(), 201);
    await db.exec("reset role");
    await db.exec(`
      insert into public.shops(name,name_kana,latitude,longitude)
      values ('上限確認店202','じょうげんかくにん',35,139);
    `);
    await asUser(null);
    assert.equal(await matchCount(), 202);
    await db.exec("reset role");
    await db.exec(`
      insert into public.shops(name,name_kana,latitude,longitude)
      select '上限確認店' || n,'じょうげんかくにん',35,139
      from generate_series(203,1201) n;
    `);
    await asUser(null);
    assert.equal(await matchCount(), 1201);
    assert.equal(
      await scalar<number>(
        "select count(*)::integer from public.search_shops('上限確認店',$1,34,36,138,140)",
        [brand],
      ),
      0,
    );
  } finally {
    await db.exec("rollback; reset role");
  }
});
test("shop candidate search orders by distance and supports paging", async () => {
  await db.exec("reset role");
  await db.query(
    `insert into public.shops(name,name_kana,latitude,longitude) values
      ('距離順 遠い店','きょりじゅん とおいみせ',36,139),
      ('距離順 近い店','きょりじゅん ちかいみせ',35.001,139),
      ('距離順 中間店','きょりじゅん ちゅうかんみせ',35.1,139),
      ('づ表記店','つづきのみせ',35,139)`,
  );
  await asUser(null);

  const firstPage = await db.query<{ name: string }>(
    "select name from public.search_shop_candidates('距離順',35,139,2,0)",
  );
  const secondPage = await db.query<{ name: string }>(
    "select name from public.search_shop_candidates('距離順',35,139,2,2)",
  );

  assert.deepEqual(
    firstPage.rows.map(({ name }) => name),
    ["距離順 近い店", "距離順 中間店"],
  );
  assert.deepEqual(
    secondPage.rows.map(({ name }) => name),
    ["距離順 遠い店"],
  );
  assert.deepEqual(
    (
      await db.query<{ name: string }>(
        "select name from public.search_shop_candidates('つずき',35,139,2,0)",
      )
    ).rows.map(({ name }) => name),
    ["づ表記店"],
  );
});
test("shop candidate search matches all terms across names, kana and locations", async () => {
  await db.exec("reset role; begin");
  try {
    await db.exec(`
      insert into public.shops(name,name_kana,prefecture,city,latitude,longitude,is_active)
      values
        ('酒商山田 本店','しゅしょうやまだ ほんてん','神奈川県','横浜市中区',35.46,139.63,true),
        ('酒商山田 支店','しゅしょうやまだ してん','神奈川県','横浜市西区',35.50,139.63,true),
        ('酒商山田 川崎店','しゅしょうやまだ かわさきてん','神奈川県','川崎市',35.455,139.63,true),
        ('港の酒屋','みなとのさかや','神奈川県','横浜市中区',35.47,139.63,true),
        ('酒商山田 所在地未登録','しゅしょうやまだ',null,null,35.44,139.63,true),
        ('酒商山田 旧店舗','しゅしょうやまだ','神奈川県','横浜市中区',35.46,139.63,false);
    `);
    await asUser(null);

    const matchingNames = async (query: string, limit = 10, offset = 0) => {
      const { rows } = await db.query<{ name: string }>(
        "select name from public.search_shop_candidates($1,35.46,139.63,$2,$3)",
        [query, limit, offset],
      );
      return rows.map(({ name }) => name);
    };

    const yokohamaShops = ["酒商山田 本店", "港の酒屋", "酒商山田 支店"];
    assert.deepEqual(await matchingNames("横浜"), yokohamaShops);
    assert.deepEqual(await matchingNames("神奈川　横浜"), yokohamaShops);
    assert.deepEqual(await matchingNames("酒商山田　横浜"), [
      "酒商山田 本店",
      "酒商山田 支店",
    ]);
    assert.deepEqual(await matchingNames(" 横浜 　しゅしょうやまだ ", 1, 1), [
      "酒商山田 支店",
    ]);
    assert.deepEqual(await matchingNames("酒商山田 横浜 川崎"), []);
    assert.deepEqual(await matchingNames("酒商山田 所在地未登録"), [
      "酒商山田 所在地未登録",
    ]);
    const nameOnly = async (query: string, limit = 10, offset = 0) => {
      const { rows } = await db.query<{ name: string }>(
        "select name from public.search_shop_name_candidates($1,35.46,139.63,$2,$3)",
        [query, limit, offset],
      );
      return rows.map(({ name }) => name);
    };
    assert.deepEqual(await nameOnly("横浜"), []);
    assert.deepEqual(await nameOnly("酒商山田　横浜"), []);
    assert.deepEqual(await nameOnly("酒商山田　川崎"), ["酒商山田 川崎店"]);
    assert.deepEqual(await nameOnly("しゅしょうやまだ", 1, 1), [
      "酒商山田 川崎店",
    ]);
  } finally {
    await db.exec("rollback; reset role");
  }
});
test("only owner/admin can edit sighting; dates recompute on edit and soft delete", async () => {
  await asUser(bob);
  await assert.rejects(
    db.query("select public.edit_sighting($1,'2026-01-01','不正',false)", [
      sighting,
    ]),
  );
  await asUser(alice);
  await db.query("select public.edit_sighting($1,'2026-01-01','修正',false)", [
    sighting,
  ]);
  assert.equal(
    await scalar(
      "select first_seen_at::text from public.shop_brands where brand_id=$1",
      [brand],
    ),
    "2026-01-01",
  );
  await db.query("select public.edit_sighting($1,'2026-01-01','修正',true)", [
    sighting,
  ]);
  assert.equal(
    await scalar(
      "select first_seen_at::text from public.shop_brands where brand_id=$1",
      [brand],
    ),
    "2026-01-02",
  );
  await asUser(null);
  assert.equal(
    (await db.query("select * from public.sightings where id=$1", [sighting]))
      .rows.length,
    0,
  );
});
test("master edits append history; source metadata and unsupported entity fields rejected", async () => {
  await asUser(alice);
  await db.query(
    "select public.save_master('shop',$1,'{\"name\":\"更新したテスト酒屋\"}','名前を修正')",
    [shop],
  );
  assert.equal(
    await scalar(
      "select after_data->>'name' from public.change_histories where entity_id=$1 order by created_at desc limit 1",
      [shop],
    ),
    "更新したテスト酒屋",
  );
  await assert.rejects(
    db.query("select public.save_master('brand',$1,'{\"source\":\"fake\"}')", [
      brand,
    ]),
  );
  await assert.rejects(
    db.query(
      "select public.save_master('shop_brand',$1,'{\"is_active\":false}')",
      [shop],
    ),
  );
});
test("only the registering user or an administrator can deactivate a shop", async () => {
  await asUser(bob);
  await assert.rejects(
    db.query("select public.save_master('shop',$1,'{\"is_active\":false}')", [
      shop,
    ]),
    /登録者または管理者/,
  );
  assert.equal(
    await scalar<boolean>("select is_active from public.shops where id=$1", [
      shop,
    ]),
    true,
  );

  await asUser(alice);
  await assert.rejects(
    db.query("select public.save_master('shop',$1,'{\"is_active\":false}')", [
      shop,
    ]),
    /変更理由を入力してください/,
  );
  await assert.rejects(
    db.query(
      "select public.save_master('shop',$1,'{\"is_active\":false}','あああ')",
      [shop],
    ),
    /同じ文字の繰り返し/,
  );
  await db.query(
    "select public.save_master('shop',$1,'{\"is_active\":false}','閉店を確認')",
    [shop],
  );
  assert.equal(
    await scalar<boolean>("select is_active from public.shops where id=$1", [
      shop,
    ]),
    false,
  );

  await asUser(admin);
  await db.query(
    "select public.save_master('shop',$1,'{\"is_active\":true}')",
    [shop],
  );
  assert.equal(
    await scalar<boolean>("select is_active from public.shops where id=$1", [
      shop,
    ]),
    true,
  );
});
test("history pages include all users by default and can exclude administrators", async () => {
  await asUser(admin);
  const historyShop = await scalar(
    "select public.save_master('shop',null,$1,'管理者が登録')",
    [
      JSON.stringify({
        name: "履歴フィルター酒店",
        name_kana: "りれきふぃるたーさけてん",
        prefecture: "東京都",
        city: "台東区",
        latitude: 35.71,
        longitude: 139.78,
      }),
    ],
  );
  await asUser(bob);
  await db.query(
    "select public.save_master('shop',$1,'{\"name\":\"履歴フィルター酒店・利用者更新\"}','利用者が更新')",
    [historyShop],
  );
  await asUser(admin);
  await db.query(
    "select public.save_master('shop',$1,'{\"name\":\"履歴フィルター酒店・管理者更新\"}','管理者が更新')",
    [historyShop],
  );

  await asUser(null);
  const allUsersDefault = await db.query<{
    user_name: string;
    total_count: number;
  }>(
    "select user_name,total_count::integer from public.history_page('shop',$1)",
    [historyShop],
  );
  assert.equal(allUsersDefault.rows.length, 3);
  assert.ok(allUsersDefault.rows.every((row) => row.total_count === 3));

  const nonAdmin = await db.query<{
    user_name: string;
    total_count: number;
  }>(
    "select user_name,total_count::integer from public.history_page('shop',$1,null,false,0,30)",
    [historyShop],
  );
  assert.equal(nonAdmin.rows.length, 1);
  assert.equal(nonAdmin.rows[0].user_name, "Bob");
  assert.equal(nonAdmin.rows[0].total_count, 1);
});
test("grouped history keeps consecutive entries, day counts and details across pages", async () => {
  await db.exec("reset role");
  const historyShop = "20000000-0000-4000-8000-000000000001";
  const insert = async (
    actor: string,
    time: string,
    confirmationOnly = false,
  ) => {
    await db.query(
      `insert into public.change_histories(entity_type,entity_id,action,before_data,after_data,changed_by,created_at)
       values('shop_brand',gen_random_uuid(),$1,$2::jsonb,$3::jsonb,$4,$5)`,
      [
        confirmationOnly ? "update" : "create",
        confirmationOnly
          ? JSON.stringify({
              shop_id: historyShop,
              status: "available",
              last_seen_at: "2026-12-21",
            })
          : null,
        JSON.stringify({
          shop_id: historyShop,
          status: "available",
          last_seen_at: "2026-12-22",
        }),
        actor,
        time,
      ],
    );
  };
  await insert(admin, "2026-12-23T04:00:00Z");
  await insert(admin, "2026-12-23T03:55:00Z", true);
  await insert(admin, "2026-12-23T03:50:00Z");
  await insert(bob, "2026-12-23T03:40:00Z");
  await insert(admin, "2026-12-23T03:30:00Z");
  await insert(admin, "2026-12-22T03:00:00Z");
  await asUser(null);
  const days = await db.query<{
    day_count: number;
    total_count: number;
    day_total: number;
  }>(
    "select day_count::int,total_count::int,day_total::int from public.history_feed_days('shop_brand',null,$1,'all',0,15)",
    [historyShop],
  );
  assert.deepEqual(
    days.rows.map((day) => day.day_count),
    [4, 1],
  );
  assert.ok(
    days.rows.every((day) => day.total_count === 5 && day.day_total === 2),
  );
  const rangedDays = await db.query<{
    day: string;
    day_count: number;
    total_count: number;
    day_total: number;
  }>(
    "select day::text,day_count::int,total_count::int,day_total::int from public.history_feed_days_in_range('2026-12-23','2026-12-23','shop_brand',null,$1,'all')",
    [historyShop],
  );
  assert.deepEqual(rangedDays.rows, [
    { day: "2026-12-23", day_count: 4, total_count: 4, day_total: 1 },
  ]);
  const groups = await db.query<{
    id: string;
    last_id: string;
    group_count: number;
    day_count: number;
    total_count: number;
    group_total: number;
  }>(
    "select id,last_id,group_count::int,day_count::int,total_count::int,group_total::int from public.history_feed_day_page('2026-12-23','shop_brand',null,$1,'all',0,2)",
    [historyShop],
  );
  assert.deepEqual(
    groups.rows.map((group) => group.group_count),
    [2, 1],
  );
  assert.ok(
    groups.rows.every(
      (group) =>
        group.day_count === 4 &&
        group.total_count === 4 &&
        group.group_total === 3,
    ),
  );
  const second = await db.query<{ group_count: number; day_count: number }>(
    "select group_count::int,day_count::int from public.history_feed_day_page('2026-12-23','shop_brand',null,$1,'all',2,2)",
    [historyShop],
  );
  assert.deepEqual(
    second.rows.map((group) => [group.group_count, group.day_count]),
    [[1, 4]],
  );
  const firstGroup = groups.rows[0];
  const details = await db.query<{ id: string }>(
    "select id from public.history_group_details($1,$2,0,20)",
    [firstGroup.id, firstGroup.last_id],
  );
  assert.deepEqual(
    details.rows.map((row) => row.id),
    [firstGroup.id, firstGroup.last_id],
  );
  assert.equal(
    await scalar<number>(
      "select count(*)::int from public.history_group_details($1,$2,1,20)",
      [firstGroup.id, firstGroup.last_id],
    ),
    1,
  );
  assert.equal(
    await scalar<number>(
      "select count(*)::int from public.history_feed_day_page('2026-12-23','shop_brand',null,$1,'non_admin')",
      [historyShop],
    ),
    1,
  );
  await asUser(admin);
  assert.equal(
    await scalar<number>(
      "select max(total_count)::int from public.history_feed_days('shop_brand',null,$1,'self')",
      [historyShop],
    ),
    4,
  );
  await db.exec("reset role");
  await db.query(
    `insert into public.change_histories(entity_type,entity_id,action,before_data,after_data,changed_by,created_at)
     values('shop',$1,'update','{"name":"旧店名"}','{"name":"新店名"}',$2,'2026-12-23T03:45:00Z')`,
    [historyShop, admin],
  );
  await asUser(null);
  const targetGroups = await db.query<{
    id: string;
    last_id: string;
    group_count: number;
    shop_brand_count: number;
    total_count: number;
    group_total: number;
  }>(
    "select id,last_id,group_count::int,shop_brand_count::int,total_count::int,group_total::int from public.history_feed_target_page('2026-12-23',null,null,$1,'all',0,30)",
    [historyShop],
  );
  assert.deepEqual(
    targetGroups.rows.map((group) => [
      group.group_count,
      group.shop_brand_count,
    ]),
    [
      [4, 3],
      [1, 1],
    ],
  );
  assert.ok(
    targetGroups.rows.every(
      (group) => group.total_count === 5 && group.group_total === 2,
    ),
  );
  const mixed = targetGroups.rows[0];
  const mixedDetails = await db.query<{ entity_type: string }>(
    "select entity_type from public.history_target_group_details($1,$2,0,20)",
    [mixed.id, mixed.last_id],
  );
  assert.deepEqual(
    mixedDetails.rows.map((row) => row.entity_type),
    ["shop_brand", "shop_brand", "shop", "shop_brand"],
  );
  const filtered = await db.query<{
    id: string;
    last_id: string;
    group_count: number;
  }>(
    "select id,last_id,group_count::int from public.history_feed_target_page('2026-12-23','shop_brand',null,$1,'all',0,30)",
    [historyShop],
  );
  assert.deepEqual(
    filtered.rows.map((row) => row.group_count),
    [3, 1],
  );
  assert.equal(
    await scalar<number>(
      "select count(*)::int from public.history_target_group_details($1,$2,0,20,'shop_brand')",
      [filtered.rows[0].id, filtered.rows[0].last_id],
    ),
    3,
  );
  await db.exec("reset role");
  await db.query(
    `insert into public.change_histories(entity_type,entity_id,action,before_data,after_data,changed_by,created_at)
     values('shop',$1,'create',null,'{"name":"旧店名"}',$2,'2026-12-23T03:20:00Z'),
           ('shop',$1,'deactivate','{"name":"新店名","is_active":true}','{"name":"新店名","is_active":false}',$2,'2026-12-23T04:10:00Z')`,
    [historyShop, admin],
  );
  await asUser(null);
  const actions = await db.query<{
    master_actions: string[];
    shop_brand_count: number;
    group_count: number;
  }>(
    "select master_actions,shop_brand_count::int,group_count::int from public.history_feed_action_page('2026-12-23',null,null,$1,'all')",
    [historyShop],
  );
  assert.deepEqual(actions.rows, [
    {
      master_actions: ["create", "deactivate", "update"],
      shop_brand_count: 3,
      group_count: 6,
    },
    { master_actions: [], shop_brand_count: 1, group_count: 1 },
  ]);
  await db.exec("reset role");
  const relationId = "20000000-0000-4000-8000-000000000002";
  for (const [beforeStatus, afterStatus, time] of [
    ["available", "unavailable", "2026-12-23T03:42:00Z"],
    ["unavailable", "removed", "2026-12-23T03:43:00Z"],
    ["removed", "available", "2026-12-23T03:44:00Z"],
  ]) {
    await db.query(
      `insert into public.change_histories(entity_type,entity_id,action,before_data,after_data,changed_by,created_at)
       values('shop_brand',$1,'update',$2::jsonb,$3::jsonb,$4,$5)`,
      [
        relationId,
        JSON.stringify({
          shop_id: historyShop,
          status: beforeStatus,
          is_active: beforeStatus !== "removed",
        }),
        JSON.stringify({
          shop_id: historyShop,
          status: afterStatus,
          is_active: afterStatus !== "removed",
        }),
        admin,
        time,
      ],
    );
  }
  await asUser(null);
  const operations = await db.query<{
    id: string;
    last_id: string;
    entity_type: string;
    group_operation: string;
    group_count: number;
    user_name: string;
  }>(
    "select id,last_id,entity_type,group_operation,group_count::int,user_name from public.history_feed_operation_page('2026-12-23',null,null,$1,'all')",
    [historyShop],
  );
  assert.equal(operations.rows.length, 7);
  const scopedPage = await db.query<{
    id: string;
    group_total: number;
    day: string;
  }>(
    "select id,group_total::int,(created_at at time zone 'Asia/Tokyo')::date::text as day from public.history_feed_scoped_operation_page(null,null,$1,'all',0,7)",
    [historyShop],
  );
  assert.deepEqual(
    scopedPage.rows.map((row) => row.id),
    operations.rows.map((row) => row.id),
  );
  assert.ok(scopedPage.rows.every((row) => row.group_total === 8));
  const scopedNext = await db.query<{ day: string }>(
    "select (created_at at time zone 'Asia/Tokyo')::date::text as day from public.history_feed_scoped_operation_page(null,null,$1,'all',7,7)",
    [historyShop],
  );
  assert.deepEqual(scopedNext.rows, [{ day: "2026-12-22" }]);
  assert.deepEqual(
    operations.rows
      .filter(
        (row) => row.user_name === "Admin" && row.entity_type === "shop_brand",
      )
      .map((row) => [row.group_operation, row.group_count])
      .sort(),
    [
      ["create", 4],
      ["deactivate", 1],
      ["update", 1],
    ],
  );
  const registered = operations.rows.find(
    (row) =>
      row.user_name === "Admin" &&
      row.entity_type === "shop_brand" &&
      row.group_operation === "create",
  )!;
  assert.equal(
    await scalar<number>(
      "select count(*)::int from public.history_operation_group_details($1,$2,0,20)",
      [registered.id, registered.last_id],
    ),
    4,
  );
});

test("admin restore adds immutable history, ordinary users denied", async () => {
  const history = await scalar(
    "select id from public.change_histories where entity_id=$1 and action='create'",
    [shop],
  );
  await asUser(alice);
  await assert.rejects(
    db.query("select public.restore_history($1)", [history]),
  );
  await asUser(admin);
  await db.query("select public.restore_history($1)", [history]);
  assert.equal(
    await scalar("select name from public.shops where id=$1", [shop]),
    "【テスト】酒屋",
  );
  assert.equal(
    await scalar(
      "select action from public.change_histories where entity_id=$1 order by created_at desc limit 1",
      [shop],
    ),
    "restore",
  );
  await assert.rejects(
    db.query("delete from public.change_histories where id=$1", [history]),
  );
  await db.exec("reset role");
  await assert.rejects(
    db.query("delete from public.change_histories where id=$1", [history]),
  );
});
test("deactivated masters cannot receive posts, and disappear from search", async () => {
  await asUser(admin);
  await db.query(
    "select public.save_master('brand',$1,'{\"is_active\":false}')",
    [brand],
  );
  assert.equal(
    (await db.query("select * from public.search_shops('', $1)", [brand])).rows
      .length,
    0,
  );
  await assert.rejects(
    db.query("select public.post_sighting($1,$2,'2026-01-15',null)", [
      shop,
      brand,
    ]),
  );
  await db.query(
    "select public.save_master('brand',$1,'{\"is_active\":true}')",
    [brand],
  );
});
test("posting reactivates an existing relation and keeps unique identity", async () => {
  await db.exec("reset role");
  await db.query(
    "update public.shop_brands set is_active=false,status='unavailable' where brand_id=$1",
    [brand],
  );
  const id = await scalar(
    "select id from public.shop_brands where brand_id=$1",
    [brand],
  );
  await asUser(alice);
  await db.query("select public.post_sighting($1,$2,'2026-01-25',null)", [
    shop,
    brand,
  ]);
  assert.equal(
    await scalar(
      "select id from public.shop_brands where brand_id=$1 and is_active",
      [brand],
    ),
    id,
  );
});

test("any authenticated session can set the three shop-brand statuses", async () => {
  await asUser(null);
  await assert.rejects(
    db.query("select public.set_shop_brand_status($1,$2,'unavailable')", [
      shop,
      brand,
    ]),
  );
  await asUser(bob);
  await db.query(
    "select public.set_shop_brand_status($1,$2,'unavailable','現在は見当たらない')",
    [shop, brand],
  );
  assert.deepEqual(
    (
      await db.query(
        "select status,is_active from public.shop_brands where shop_id=$1 and brand_id=$2",
        [shop, brand],
      )
    ).rows[0],
    { status: "unavailable", is_active: false },
  );
  await asUser(guest);
  await db.query(
    "select public.set_shop_brand_status($1,$2,'incorrect','誤登録')",
    [shop, brand],
  );
  assert.equal(
    await scalar(
      "select status from public.shop_brands where shop_id=$1 and brand_id=$2",
      [shop, brand],
    ),
    "incorrect",
  );
  await asUser(alice);
  await db.query("select public.set_shop_brand_status($1,$2,'available')", [
    shop,
    brand,
  ]);
});

test("only administrators can remove shop brands while preserving their audit trail", async () => {
  await db.exec("reset role; begin");
  try {
    const target = [shop, otherBrand];
    const status = () =>
      scalar(
        "select status from public.shop_brands where shop_id=$1 and brand_id=$2",
        target,
      );
    const remove = () =>
      scalar("select public.admin_remove_shop_brand($1,$2)", target);
    await asUser(alice);
    const observation = await scalar(
      "select public.post_sighting($1,$2,'2026-01-02','店頭で確認')",
      target,
    );
    const previousVersion = await scalar(
      "select id from public.change_histories where entity_type='shop_brand' and entity_id=(select shop_brand_id from public.sightings where id=$1) and after_data->>'status'='available' limit 1",
      [observation],
    );
    await db.exec("savepoint shop_brand_removal_permission");
    await assert.rejects(remove(), /管理者のみ/);
    await db.exec("rollback to savepoint shop_brand_removal_permission");
    assert.equal(await status(), "available");

    await asUser(admin);
    const relation = await remove();
    assert.equal(await remove(), relation);
    assert.equal(await status(), "removed");
    assert.equal(
      await scalar<boolean>(
        "select is_active from public.shop_brands where id=$1",
        [relation],
      ),
      false,
    );
    assert.equal(
      await scalar("select shop_brand_id from public.sightings where id=$1", [
        observation,
      ]),
      relation,
    );
    assert.equal(
      await scalar<number>(
        "select count(*)::int from public.change_histories where entity_id=$1 and after_data->>'status'='removed'",
        [relation],
      ),
      1,
    );

    await db.query("select public.restore_history($1)", [previousVersion]);
    assert.equal(await status(), "available");
    await remove();
    await asUser(alice);
    assert.equal(
      await scalar(
        "select public.set_shop_brand_status($1,$2,'available')",
        target,
      ),
      relation,
    );
    assert.equal(await status(), "available");
  } finally {
    await db.exec("rollback");
  }
});

test("signed-in users can copy available brands without overwriting target data", async () => {
  await db.exec("reset role");
  const copyBrandOne = await scalar(
    "insert into public.brands(name,source,source_id) values('コピー酒一','sakenowa','copy-brand-1') returning id",
  );
  const copyBrandTwo = await scalar(
    "insert into public.brands(name,source,source_id) values('コピー酒二','sakenowa','copy-brand-2') returning id",
  );
  await asUser(bob);
  const copySource = await scalar("select public.save_master('shop',null,$1)", [
    JSON.stringify({
      name: "コピー元酒店",
      name_kana: "こぴーもとさけてん",
      prefecture: "東京都",
      city: "中央区",
      latitude: 35.67,
      longitude: 139.77,
    }),
  ]);
  const copyTargetOne = await scalar(
    "select public.save_master('shop',null,$1)",
    [
      JSON.stringify({
        name: "コピー先一号店",
        name_kana: "こぴーさきいちごうてん",
        prefecture: "東京都",
        city: "港区",
        latitude: 35.66,
        longitude: 139.75,
      }),
    ],
  );
  const copyTargetTwo = await scalar(
    "select public.save_master('shop',null,$1)",
    [
      JSON.stringify({
        name: "コピー先二号店",
        name_kana: "こぴーさきにごうてん",
        prefecture: "東京都",
        city: "新宿区",
        latitude: 35.69,
        longitude: 139.7,
      }),
    ],
  );

  await db.query("select public.post_sighting($1,$2,'2026-09-01',null)", [
    copySource,
    copyBrandOne,
  ]);
  await db.query("select public.set_shop_brand_status($1,$2,'available')", [
    copySource,
    copyBrandTwo,
  ]);
  await db.query("select public.set_shop_brand_status($1,$2,'available')", [
    copyTargetOne,
    copyBrandOne,
  ]);
  await db.query("select public.set_shop_brand_status($1,$2,'incorrect')", [
    copyTargetOne,
    copyBrandOne,
  ]);

  const preview = await scalar<{
    source_count: number;
    target_count: number;
    add_count: number;
    skip_count: number;
  }>("select public.preview_shop_brand_copy($1,$2)", [
    copySource,
    [copyTargetOne, copyTargetTwo],
  ]);
  assert.deepEqual(
    {
      source_count: preview.source_count,
      target_count: preview.target_count,
      add_count: preview.add_count,
      skip_count: preview.skip_count,
    },
    { source_count: 2, target_count: 2, add_count: 3, skip_count: 1 },
  );

  const result = await scalar<{ copied_count: number; skip_count: number }>(
    "select public.copy_shop_brands($1,$2)",
    [copySource, [copyTargetOne, copyTargetTwo]],
  );
  assert.equal(result.copied_count, 3);
  assert.equal(result.skip_count, 1);
  assert.equal(
    await scalar(
      "select status from public.shop_brands where shop_id=$1 and brand_id=$2",
      [copyTargetOne, copyBrandOne],
    ),
    "incorrect",
  );
  assert.deepEqual(
    (
      await db.query(
        "select first_seen_at,last_seen_at from public.shop_brands where shop_id=$1 and brand_id=$2",
        [copyTargetTwo, copyBrandOne],
      )
    ).rows[0],
    { first_seen_at: null, last_seen_at: null },
  );
  assert.equal(
    await scalar<number>(
      "select count(*)::integer from public.sightings s join public.shop_brands sb on sb.id=s.shop_brand_id where sb.shop_id=any($1::uuid[])",
      [[copyTargetOne, copyTargetTwo]],
    ),
    0,
  );
  assert.equal(
    await scalar<number>(
      "select count(*)::integer from public.change_histories where changed_by=$1 and reason='取扱銘柄一括コピー: コピー元酒店からコピー'",
      [bob],
    ),
    3,
  );

  const repeated = await scalar<{ copied_count: number; skip_count: number }>(
    "select public.copy_shop_brands($1,$2)",
    [copySource, [copyTargetOne, copyTargetTwo]],
  );
  assert.equal(repeated.copied_count, 0);
  assert.equal(repeated.skip_count, 4);

  await asUser(guest);
  await assert.rejects(
    db.query("select public.copy_shop_brands($1,$2)", [
      copySource,
      [copyTargetOne],
    ]),
    /ログインしてください/,
  );
});

test("account contribution summary excludes incorrect data and finds favorite shops", async () => {
  await asUser(alice);
  await db.query("select public.set_shop_brand_status($1,$2,'available')", [
    shop,
    thirdBrand,
  ]);
  await db.query("select public.set_shop_brand_status($1,$2,'available')", [
    shop,
    invalidBrand,
  ]);
  await db.query("select public.set_shop_brand_status($1,$2,'incorrect')", [
    shop,
    invalidBrand,
  ]);
  const summary = await scalar<{
    shop_brand_count: number;
    shop_count: number;
    resolved_brand_request_count: number;
    approved_brand_application_count: number;
    favorite_shops: Array<{
      shop_id: string;
      shop_name: string;
      contribution_count: number;
    }>;
  }>("select public.get_my_contribution_summary()");
  assert.equal(summary.shop_brand_count, 2);
  assert.equal(summary.shop_count, 1);
  assert.equal(summary.resolved_brand_request_count, 0);
  assert.equal(summary.approved_brand_application_count, 0);
  assert.deepEqual(summary.favorite_shops, [
    {
      shop_id: shop,
      shop_name: "【テスト】酒屋",
      contribution_count: 2,
    },
  ]);

  await asUser(guest);
  const guestSummary = await scalar<{
    shop_brand_count: number;
    approved_brand_application_count: number;
    favorite_shops: unknown[];
  }>("select public.get_my_contribution_summary()");
  assert.equal(guestSummary.shop_brand_count, 1);
  assert.equal(guestSummary.approved_brand_application_count, 1);
  assert.deepEqual(guestSummary.favorite_shops, []);
  await asUser(null);
  await assert.rejects(db.query("select public.get_my_contribution_summary()"));
});

test("source shops without required search fields stay out of search results", async () => {
  await db.exec("reset role");
  await db.query(
    "insert into public.shops(name,prefecture,city,latitude,longitude,source,source_id,source_url) values('取込酒店','北海道',null,null,null,'sakeno.com','999','https://www.sakeno.com/sakaya/999/')",
  );
  await asUser(null);
  assert.equal(
    (await db.query("select * from public.search_shops('取込酒店')")).rows
      .length,
    0,
  );
  assert.equal(
    (
      await db.query(
        "select * from public.search_shops('',null,34,36,138,140) where name='取込酒店'",
      )
    ).rows.length,
    0,
  );
});

test("Google geocodes receive a server timestamp and remain visible after expiry", async () => {
  await asUser(alice);
  const googleShop = await scalar("select public.save_master('shop',null,$1)", [
    JSON.stringify({
      name: "Google位置テスト店",
      name_kana: "ぐーぐるいちてすとてん",
      prefecture: "東京都",
      city: "千代田区",
      latitude: 35.681,
      longitude: 139.767,
      geocode_source: "google",
      geocode_precision: "ROOFTOP",
    }),
  ]);
  assert.equal(
    await scalar<string>(
      "select case when geocoded_at is not null then 'yes' else 'no' end from public.shops where id=$1",
      [googleShop],
    ),
    "yes",
  );
  assert.equal(
    (
      await db.query(
        "select * from public.search_shops('',null,35,36,139,140) where id=$1",
        [googleShop],
      )
    ).rows.length,
    1,
  );
  await db.exec("reset role");
  await db.query(
    "update public.shops set geocoded_at=now()-interval '31 days' where id=$1",
    [googleShop],
  );
  await asUser(null);
  assert.equal(
    (
      await db.query(
        "select * from public.search_shops('',null,35,36,139,140) where id=$1",
        [googleShop],
      )
    ).rows.length,
    1,
  );
  assert.equal(
    (
      await db.query(
        "select * from public.search_shops('Google位置テスト店') where id=$1",
        [googleShop],
      )
    ).rows.length,
    1,
  );
});

test("anonymous contributions can be claimed by an existing account exactly once", async () => {
  await asUser(guest);
  const token = await scalar(
    "select public.begin_anonymous_account_transfer()",
  );
  const historyCount = await scalar<number>(
    "select count(*)::integer from public.change_histories",
  );

  await asUser(alice);
  assert.equal(
    await scalar("select public.claim_anonymous_account_transfer($1)", [token]),
    guest,
  );
  assert.equal(
    await scalar<number>(
      "select count(*)::integer from public.change_histories",
    ),
    historyCount,
  );
  for (const [table, column] of [
    ["shop_brands", "created_by"],
    ["sightings", "user_id"],
    ["change_histories", "changed_by"],
  ])
    assert.equal(
      await scalar<number>(
        `select count(*)::integer from public.${table} where ${column}=$1`,
        [guest],
      ),
      0,
    );
  await assert.rejects(
    db.query("select public.claim_anonymous_account_transfer($1)", [token]),
    /引き継ぎ情報が見つかりません/,
  );
});

test("approved shop product imports are atomic, repeatable, and keep private provenance", async () => {
  await db.exec("reset role");
  const importedBrand = await scalar(
    "insert into public.brands(name,source,source_id) values('公式サイト取込酒','sakenowa','import-brand-1') returning id",
  );
  await db.exec("set role service_role");
  const payload = JSON.stringify([
    {
      brand_id: importedBrand,
      source_name: "公式サイト取込酒 純米 720ml",
      source_url: "https://shop.example/products/1",
    },
  ]);
  const first = await scalar<{
    import_id: string;
    added_brands: number;
    approved_items: number;
  }>("select public.import_shop_products($1,$2,$3,$4,$5)", [
    shop,
    "https://shop.example/products",
    "2026-09-16T00:00:00.000Z",
    "a".repeat(64),
    payload,
  ]);
  assert.equal(first.added_brands, 1);
  assert.equal(first.approved_items, 1);

  const second = await scalar<{
    import_id: string;
    added_brands: number;
    unchanged_brands: number;
  }>("select public.import_shop_products($1,$2,$3,$4,$5)", [
    shop,
    "https://shop.example/products",
    "2026-09-16T00:00:00.000Z",
    "a".repeat(64),
    payload,
  ]);
  assert.equal(second.added_brands, 0);
  assert.equal(second.unchanged_brands, 1);

  await db.exec("reset role");
  assert.equal(
    await scalar<number>(
      "select count(*)::integer from public.shop_brands where shop_id=$1 and brand_id=$2 and status='available'",
      [shop, importedBrand],
    ),
    1,
  );
  assert.equal(
    await scalar<number>(
      "select count(*)::integer from public.shop_product_import_items where import_id in ($1,$2)",
      [first.import_id, second.import_id],
    ),
    2,
  );
  await asUser(alice);
  await assert.rejects(db.query("select * from public.shop_product_imports"));
});

test("shop directory returns active cards with their displayed brand counts", async () => {
  await db.exec("reset role");
  const mappedShop = await scalar(
    "insert into public.shops(name,name_kana,prefecture,city,latitude,longitude,google_place_id) values('地図一覧テスト店','ちずいちらんてすとてん','東京都','千代田区',35.6,139.7,'test-directory-place-id') returning id",
  );
  await asUser(null);
  const { rows: cards } = await db.query<{ id: string; brand_count: number }>(
    "select id,brand_count from public.shop_directory()",
  );
  assert.ok(cards.some((card) => card.id === shop));
  assert.equal(
    await scalar(
      "select google_place_id from public.shop_directory() where id=$1",
      [mappedShop],
    ),
    "test-directory-place-id",
  );
  const { rows: totals } = await db.query<{ shop_id: string; total: number }>(
    "select * from public.shop_brand_totals($1::uuid[])",
    [cards.map((card) => card.id)],
  );
  const countByShop = new Map(totals.map((row) => [row.shop_id, row.total]));
  for (const card of cards)
    assert.equal(card.brand_count, countByShop.get(card.id));
  const remaining = cards.slice(1).map((card) => card.id);
  const { rows: afterFirst } = await db.query<{ id: string }>(
    "select id from public.shop_directory($1)",
    [cards[0].id],
  );
  assert.deepEqual(
    afterFirst.map((card) => card.id),
    remaining,
  );
  assert.equal(
    await scalar<number>(
      "select count(*)::int from public.shop_directory(null,1)",
    ),
    1,
  );
});

test("shop history restores the shop and every changed relation as one scoped operation", async () => {
  await asUser(admin);
  const createShop = (name: string) =>
    scalar("select public.save_master('shop',null,$1)", [
      JSON.stringify({
        name,
        name_kana: "いっかつふくげんてすと",
        prefecture: "東京都",
        city: "文京区",
        latitude: 35.71,
        longitude: 139.75,
      }),
    ]);
  const targetShop = await createShop("一括復元テスト酒店");
  const unaffectedShop = await createShop("別の一括復元テスト酒店");
  const masterAnchor = await scalar(
    "select id from public.change_histories where entity_type='shop' and entity_id=$1",
    [targetShop],
  );
  await new Promise((resolve) => setTimeout(resolve, 5));
  const initialRelation = await scalar(
    "select public.set_shop_brand_status($1,$2,'available')",
    [targetShop, brand],
  );
  const anchor = await scalar(
    "select id from public.change_histories where entity_type='shop_brand' and entity_id=$1",
    [initialRelation],
  );
  await new Promise((resolve) => setTimeout(resolve, 5));
  await db.query("select public.save_master('shop',$1,$2)", [
    targetShop,
    JSON.stringify({
      name: "変更後の一括復元テスト酒店",
      social_urls: ["https://www.instagram.com/testshop/"],
    }),
  ]);
  await db.query("select public.set_shop_brand_status($1,$2,'unavailable')", [
    targetShop,
    brand,
  ]);
  const laterRelation = await scalar(
    "select public.set_shop_brand_status($1,$2,'available')",
    [targetShop, otherBrand],
  );
  const unaffectedRelation = await scalar(
    "select public.set_shop_brand_status($1,$2,'available')",
    [unaffectedShop, brand],
  );
  const status = (relation: string) =>
    scalar("select status from public.shop_brands where id=$1", [relation]);
  const restore = (target: string, history: string) =>
    db.query("select public.restore_entity_history('shop',$1,$2)", [
      target,
      history,
    ]);

  await asUser(alice);
  await assert.rejects(restore(targetShop, anchor), /管理者のみ/);
  await asUser(admin);
  await assert.rejects(restore(unaffectedShop, anchor), /対象の履歴/);
  await restore(targetShop, anchor);

  assert.equal(
    await scalar("select name from public.shops where id=$1", [targetShop]),
    "一括復元テスト酒店",
  );
  assert.deepEqual(
    await scalar("select social_urls from public.shops where id=$1", [
      targetShop,
    ]),
    [],
  );
  assert.equal(await status(initialRelation), "available");
  assert.equal(await status(laterRelation), "removed");
  assert.equal(await status(unaffectedRelation), "available");
  const restoreCount = () =>
    scalar<number>(
      "select count(*)::int from public.change_histories where action='restore' and entity_id=any($1::uuid[]) and reason like $2",
      [[targetShop, initialRelation, laterRelation], `%${anchor}%`],
    );
  assert.equal(await restoreCount(), 3);
  await restore(targetShop, anchor);
  assert.equal(await restoreCount(), 3);

  await restore(targetShop, masterAnchor);
  assert.equal(await status(initialRelation), "removed");
  assert.equal(await status(laterRelation), "removed");
  assert.equal(await status(unaffectedRelation), "available");
});

test("brand and brewery scoped history restores master information without changing shop relations", async () => {
  await asUser(admin);
  const targetBrewery = await scalar(
    "select public.save_master('brewery',null,$1)",
    [JSON.stringify({ name: "一括復元テスト酒蔵", prefecture: "東京都" })],
  );
  const targetBrand = await scalar(
    "select public.save_master('brand',null,$1)",
    [JSON.stringify({ name: "一括復元テスト銘柄", brewery_id: targetBrewery })],
  );
  const history = (type: string, id: string) =>
    scalar(
      "select id from public.change_histories where entity_type=$1 and entity_id=$2 and action='create'",
      [type, id],
    );
  const breweryAnchor = await history("brewery", targetBrewery);
  const brandAnchor = await history("brand", targetBrand);
  await new Promise((resolve) => setTimeout(resolve, 5));
  const relation = await scalar(
    "select public.set_shop_brand_status($1,$2,'available')",
    [shop, targetBrand],
  );
  await db.query("select public.save_master('brewery',$1,$2)", [
    targetBrewery,
    JSON.stringify({ name: "変更後テスト酒蔵" }),
  ]);
  await db.query("select public.save_master('brand',$1,$2)", [
    targetBrand,
    JSON.stringify({ name: "変更後テスト銘柄" }),
  ]);
  await db.query("select public.restore_entity_history('brewery',$1,$2)", [
    targetBrewery,
    breweryAnchor,
  ]);
  assert.equal(
    await scalar("select name from public.breweries where id=$1", [
      targetBrewery,
    ]),
    "一括復元テスト酒蔵",
  );
  assert.equal(
    await scalar("select name from public.brands where id=$1", [targetBrand]),
    "変更後テスト銘柄",
  );
  await assert.rejects(
    db.query("select public.restore_entity_history('brand',$1,$2)", [
      targetBrand,
      breweryAnchor,
    ]),
    /対象の履歴/,
  );
  await db.query("select public.restore_entity_history('brand',$1,$2)", [
    targetBrand,
    brandAnchor,
  ]);
  assert.equal(
    await scalar("select name from public.brands where id=$1", [targetBrand]),
    "一括復元テスト銘柄",
  );
  assert.equal(
    await scalar("select status from public.shop_brands where id=$1", [
      relation,
    ]),
    "available",
  );
});

test("shop rollback also withdraws additions and reverses reactivations from a later official-site import", async () => {
  await asUser(admin);
  const targetShop = await scalar("select public.save_master('shop',null,$1)", [
    JSON.stringify({
      name: "公式サイト取込復元テスト酒店",
      name_kana: "こうしきさいととりこみふくげんてすと",
      prefecture: "東京都",
      city: "文京区",
      latitude: 35.71,
      longitude: 139.75,
    }),
  ]);
  const relation = await scalar(
    "select public.set_shop_brand_status($1,$2,'available')",
    [targetShop, brand],
  );
  await db.query("select public.set_shop_brand_status($1,$2,'unavailable')", [
    targetShop,
    brand,
  ]);
  const anchor = await scalar(
    "select id from public.change_histories where entity_type='shop_brand' and entity_id=$1 and after_data->>'status'='unavailable'",
    [relation],
  );
  await new Promise((resolve) => setTimeout(resolve, 5));
  await asUser(null);
  await db.exec("reset role; set role service_role");
  await db.query("select public.import_shop_products($1,$2,$3,$4,$5)", [
    targetShop,
    "https://shop.example/products",
    "2026-12-19T00:00:00.000Z",
    "b".repeat(64),
    JSON.stringify([
      { brand_id: brand, source_name: "既存の取扱銘柄" },
      { brand_id: otherBrand, source_name: "新規の取扱銘柄" },
    ]),
  ]);
  const status = (id: string) =>
    scalar(
      "select status from public.shop_brands where shop_id=$1 and brand_id=$2",
      [targetShop, id],
    );
  await asUser(admin);
  assert.equal(await status(brand), "available");
  assert.equal(await status(otherBrand), "available");
  await db.query("select public.restore_entity_history('shop',$1,$2)", [
    targetShop,
    anchor,
  ]);
  assert.equal(await status(brand), "unavailable");
  assert.equal(await status(otherBrand), "removed");
});

test("footprints count each visitor once per hour and rank public records by recent growth and total", async () => {
  await db.exec("reset role");
  const rising = await scalar(
    "insert into public.brands(name,brewery_id) values('閲覧急上昇試験',$1) returning id",
    [brewery],
  );
  const established = await scalar(
    "insert into public.brands(name,brewery_id) values('閲覧累計試験',$1) returning id",
    [brewery],
  );
  const inactive = await scalar(
    "insert into public.brands(name,is_active) values('閲覧無効試験',false) returning id",
  );
  const hash = "a".repeat(64);
  await asUser(null);
  await assert.rejects(
    scalar("select public.record_footprint('brand',$1,$2)", [rising, hash]),
    /permission denied/,
  );
  await assert.rejects(
    db.query("select * from saketan_private.footprint_recent"),
    /permission denied/,
  );

  await db.exec("reset role; set role service_role");
  const record = (type: string, id: string, viewerHash = hash) =>
    scalar<boolean>("select public.record_footprint($1,$2,$3)", [
      type,
      id,
      viewerHash,
    ]);
  assert.equal(await record("brand", rising), true);
  assert.equal(await record("brand", rising), false);
  assert.equal(await record("brand", rising, "b".repeat(64)), true);
  assert.equal(await record("brewery", brewery), true);
  assert.equal(await record("brewery", brewery), false);
  assert.equal(await record("shop", shop), true);
  assert.equal(await record("shop", shop), false);
  assert.equal(await record("brand", inactive), false);
  assert.equal(await record("brand", rising, "invalid"), false);

  await db.exec("reset role");
  assert.equal(
    await scalar<boolean>(
      "select last_viewed_at is not null from saketan_private.footprint_totals where entity_id=$1 and entity_type='brand'",
      [rising],
    ),
    true,
  );
  await db.query(
    "update saketan_private.footprint_recent set expires_at=now()-interval '1 second' where entity_id=$1 and viewer_hash=$2",
    [rising, hash],
  );
  await db.exec("set role service_role");
  assert.equal(await record("brand", rising), true);
  await db.exec("reset role");
  assert.equal(
    await scalar<number>(
      "select views::int from saketan_private.footprint_totals where entity_id=$1 and entity_type='brand'",
      [rising],
    ),
    3,
  );
  assert.equal(
    await scalar<number>(
      "select views::int from saketan_private.footprint_daily where entity_id=$1 and entity_type='brand' and viewed_on=(now() at time zone 'Asia/Tokyo')::date",
      [rising],
    ),
    3,
  );
  await db.query(
    "insert into saketan_private.footprint_totals(entity_type,entity_id,views) values('brand',$1,100),('brand',$2,200)",
    [established, inactive],
  );
  await db.query(
    `insert into saketan_private.footprint_daily(entity_type,entity_id,viewed_on,views)
      values ('brand',$1,(now() at time zone 'Asia/Tokyo')::date-29,10),
             ('brand',$1,(now() at time zone 'Asia/Tokyo')::date-30,40),
             ('brand',$1,(now() at time zone 'Asia/Tokyo')::date-60,50)`,
    [established],
  );
  await asUser(admin);
  await db.query("select public.set_shop_brand_status($1,$2,'available')", [
    shop,
    rising,
  ]);
  await asUser(null);
  const results = await db.query<{
    ranking: string;
    id: string;
    recent_views: number;
    previous_views: number;
    carrying_shop_count: number;
  }>("select * from public.footprint_rankings('brand')");
  const trend = results.rows.filter((row) => row.ranking === "trend");
  const total = results.rows.filter((row) => row.ranking === "total");
  assert.deepEqual(
    trend.map((row) => row.id),
    [rising],
  );
  assert.deepEqual(
    total.map((row) => row.id),
    [established, rising],
  );
  assert.equal(total[0].recent_views, 10);
  assert.equal(total[0].previous_views, 40);
  assert.equal(trend[0].carrying_shop_count, 1);
  assert.equal(
    await scalar<number>(
      "select count(*)::int from public.footprint_rankings('shop') where id=$1",
      [shop],
    ),
    2,
  );
  assert.equal(
    await scalar<number>(
      "select count(*)::int from public.footprint_rankings('brewery') where id=$1",
      [brewery],
    ),
    0,
  );
});

test("the initial footprint migration seeds historical views only once", async () => {
  await db.exec("reset role; begin");
  try {
    await db.exec(`
      with new_shops as (
        insert into public.shops(name,name_kana,latitude,longitude)
        select '足あと試験'||n,'あしあとしけん'||n,35.6,139.7
        from generate_series(1,55) n returning id,name
      )
      insert into saketan_private.footprint_totals(entity_type,entity_id,views)
      select 'shop',id,case when name in ('足あと試験1','足あと試験2') then 5 else 3 end
      from new_shops;
      insert into saketan_private.footprint_daily(entity_type,entity_id,viewed_on,views)
      select 'shop',id,(now() at time zone 'Asia/Tokyo')::date,1
      from public.shops where name='足あと試験1';
    `);
    const migration = await readFile(
      new URL(
        "../supabase/migrations/202612210003_footprint_rankings.sql",
        import.meta.url,
      ),
      "utf8",
    );
    await db.exec(migration);
    await db.exec(migration);
    await asUser(null);
    const { rows } = await db.query<{
      ranking: string;
      rank_number: number;
      id: string;
      views: number;
      recent_views: number;
    }>("select * from public.footprint_rankings('shop')");
    for (const ranking of ["trend", "total"]) {
      const results = rows.filter((row) => row.ranking === ranking);
      assert.equal(results.length, 50);
      assert.deepEqual(
        results.slice(0, 3).map((row) => row.rank_number),
        [1, 1, 3],
      );
      assert.equal(results.at(-1)?.rank_number, 3);
      assert.ok(results.every((row) => row.views === row.recent_views));
      assert.equal(results[0].views, 5);
    }
    assert.deepEqual(
      rows.filter((row) => row.ranking === "trend").map((row) => row.id),
      rows.filter((row) => row.ranking === "total").map((row) => row.id),
    );
  } finally {
    await db.exec("reset role; rollback");
  }
});

test("current footprint rankings use consecutive positions, growth, rarity and deterministic tie breakers", async () => {
  await db.exec("reset role; begin");
  try {
    const addBrand = (name: string) =>
      scalar<string>(
        "insert into public.brands(name,brewery_id) values($1,$2) returning id",
        [name, brewery],
      );
    const addShop = (name: string) =>
      scalar<string>(
        "insert into public.shops(name,name_kana,latitude,longitude) values($1,'しけんさけてん',35.6,139.7) returning id",
        [name],
      );
    const rare = await addBrand("限定試験銘柄");
    const common = await addBrand("定番試験銘柄");
    const established = await addBrand("既存人気試験銘柄");
    const unknown = await addBrand("取扱未確認試験銘柄");
    const rareShop = await addShop("限定試験酒店");
    const commonShop = await addShop("定番試験酒店");
    const commonShopOlder = await addShop("定番試験酒店2");
    const otherShop = await addShop("定番試験酒店3");
    await db.query(
      `
      insert into public.shop_brands(shop_id,brand_id,status) values
        ($1,$5,'available'),($2,$6,'available'),($3,$6,'available'),($4,$6,'available'),
        ($2,$5,'unavailable')
    `,
      [rareShop, commonShop, commonShopOlder, otherShop, rare, common],
    );
    await db.query(
      `
      insert into saketan_private.footprint_totals(entity_type,entity_id,views,last_viewed_at)
      values ('brand',$1,5,now()),('brand',$2,5,now()),('brand',$3,80,now()),('brand',$4,5,now()),
        ('shop',$5,5,now()-interval '2 hours'),('shop',$6,5,now()),('shop',$7,5,now()-interval '1 hour');
    `,
      [
        rare,
        common,
        established,
        unknown,
        rareShop,
        commonShop,
        commonShopOlder,
      ],
    );
    await db.query(
      `
      insert into saketan_private.footprint_daily(entity_type,entity_id,viewed_on,views)
      values ('brand',$1,(now() at time zone 'Asia/Tokyo')::date,5),
        ('brand',$2,(now() at time zone 'Asia/Tokyo')::date,5),
        ('brand',$3,(now() at time zone 'Asia/Tokyo')::date,5),
        ('brand',$3,(now() at time zone 'Asia/Tokyo')::date-30,4),
        ('brand',$4,(now() at time zone 'Asia/Tokyo')::date,5),
        ('shop',$5,(now() at time zone 'Asia/Tokyo')::date,5),
        ('shop',$6,(now() at time zone 'Asia/Tokyo')::date,5),
        ('shop',$7,(now() at time zone 'Asia/Tokyo')::date,5)
    `,
      [
        rare,
        common,
        established,
        unknown,
        rareShop,
        commonShop,
        commonShopOlder,
      ],
    );
    await db.exec(`
      with new_shops as (
        insert into public.shops(name,name_kana,latitude,longitude)
        select '足あと連番試験'||n,'あしあとれんばんしけん'||n,35.6,139.7
        from generate_series(1,55) n returning id
      ), totals as (
        insert into saketan_private.footprint_totals(entity_type,entity_id,views)
        select 'shop',id,1 from new_shops returning entity_id
      )
      insert into saketan_private.footprint_daily(entity_type,entity_id,viewed_on,views)
      select 'shop',entity_id,(now() at time zone 'Asia/Tokyo')::date,1 from totals;
    `);
    await asUser(null);
    const rankings = (type: "brand" | "shop") =>
      db.query<{
        ranking: string;
        rank_number: number;
        id: string;
        carrying_shop_count: number | null;
      }>("select * from public.footprint_rankings($1)", [type]);
    const brandRows = (await rankings("brand")).rows;
    const brandTotal = brandRows.filter(
      (row) =>
        row.ranking === "total" &&
        [rare, common, established, unknown].includes(row.id),
    );
    const brandTrend = brandRows.filter(
      (row) =>
        row.ranking === "trend" &&
        [rare, common, established, unknown].includes(row.id),
    );
    assert.deepEqual(
      brandTotal.map((row) => row.id),
      [established, common, rare, unknown],
    );
    assert.deepEqual(
      brandTrend.map((row) => row.id),
      [rare, common, unknown, established],
    );
    assert.deepEqual(
      brandTrend.map((row) => row.carrying_shop_count),
      [1, 3, 0, 0],
    );
    const shopRows = (await rankings("shop")).rows;
    const shopTotal = shopRows.filter((row) => row.ranking === "total");
    const shopTrend = shopRows.filter((row) => row.ranking === "trend");
    assert.deepEqual(
      shopTotal.slice(0, 3).map((row) => row.id),
      [commonShop, commonShopOlder, rareShop],
    );
    assert.deepEqual(
      shopTrend.slice(0, 3).map((row) => row.id),
      [rareShop, commonShop, commonShopOlder],
    );
    for (const rows of [shopTotal, shopTrend]) {
      assert.deepEqual(
        rows.map((row) => row.rank_number),
        Array.from({ length: 50 }, (_, index) => index + 1),
      );
    }
  } finally {
    await db.exec("rollback; reset role");
  }
});

test("personal shop visits are private, atomic and idempotent and confirm availability", async () => {
  await db.exec("reset role; begin");
  try {
    const target = await scalar<string>(
      "insert into public.shops(name,name_kana,prefecture,latitude,longitude) values('足あと試験店','あしあとしけんてん','東京都',35.6,139.7) returning id",
    );
    const targetBrand = await scalar<string>(
      "insert into public.brands(name,brewery_id) values('足あと試験銘柄',$1) returning id",
      [brewery],
    );
    const visit = "10000000-0000-4000-8000-000000008001";
    const second = "10000000-0000-4000-8000-000000008002";
    const invalid = "10000000-0000-4000-8000-000000008003";
    const record = (
      id: string,
      daysAgo: number,
      brands: string[],
      memo: string,
    ) =>
      scalar<string>(
        "select public.record_shop_visit($1,$2,(now() at time zone 'Asia/Tokyo')::date-$3::int,$4,$5)",
        [id, target, daysAgo, brands, memo],
      );
    await asUser(alice);
    assert.equal(
      await record(visit, 0, [targetBrand, targetBrand], "私人メモ"),
      visit,
    );
    assert.equal(await record(visit, 0, [targetBrand], "私人メモ"), visit);
    assert.equal(await record(second, 5, [targetBrand], "再訪"), second);
    assert.equal(
      await scalar<number>("select count(*)::int from public.shop_visits"),
      2,
    );
    const summary = await scalar<any>("select public.my_shop_visits()");
    assert.equal(summary.shop_count, 1);
    assert.equal(summary.prefecture_count, 1);
    assert.equal(summary.brand_count, 1);
    assert.equal(summary.visit_count, 2);
    assert.equal(summary.visits[0].memo, "私人メモ");
    assert.equal(summary.visits[0].brands.length, 1);
    assert.equal(
      await scalar<number>(
        "select count(*)::int from public.search_shops_by_visit('visited') where id=$1",
        [target],
      ),
      1,
    );
    assert.equal(
      await scalar<number>(
        "select count(*)::int from public.search_shops_by_visit('unvisited') where id=$1",
        [target],
      ),
      0,
    );
    await db.exec("savepoint bad_visit");
    await assert.rejects(
      record(
        invalid,
        0,
        [targetBrand, "10000000-0000-4000-8000-000000008004"],
        "失敗",
      ),
      /銘柄が見つかりません/,
    );
    await db.exec("rollback to savepoint bad_visit");
    assert.equal(
      await scalar<number>("select count(*)::int from public.shop_visits"),
      2,
    );
    await asUser(bob);
    assert.equal(
      await scalar<number>("select count(*)::int from public.shop_visits"),
      0,
    );
    assert.equal(
      await scalar<number>(
        "select count(*)::int from public.shop_visit_brands",
      ),
      0,
    );
    assert.equal(
      (await scalar<any>("select public.my_shop_visits()")).visit_count,
      0,
    );
    assert.equal(
      await scalar<number>(
        "select count(*)::int from public.my_visited_shop_ids()",
      ),
      0,
    );
    assert.equal(
      await scalar<number>(
        "select count(*)::int from public.search_shops_by_visit('unvisited') where id=$1",
        [target],
      ),
      1,
    );
    await asUser(guest);
    await db.exec("savepoint guest_visit");
    await assert.rejects(record(invalid, 0, [], ""), /ログイン/);
    await db.exec("rollback to savepoint guest_visit");
    await db.exec("reset role");
    assert.equal(
      await scalar<number>(
        "select count(*)::int from public.sightings si join public.shop_brands sb on sb.id=si.shop_brand_id where sb.shop_id=$1 and sb.brand_id=$2",
        [target, targetBrand],
      ),
      2,
    );
    assert.equal(
      await scalar<number>(
        "select count(*)::int from public.sightings si join public.shop_brands sb on sb.id=si.shop_brand_id where sb.shop_id=$1 and si.comment is not null",
        [target],
      ),
      0,
    );
    assert.equal(
      await scalar<boolean>(
        "select last_seen_at=(now() at time zone 'Asia/Tokyo')::date from public.shop_brands where shop_id=$1 and brand_id=$2",
        [target, targetBrand],
      ),
      true,
    );
    await asUser(null);
    await db.exec("savepoint anon_visit");
    await assert.rejects(
      db.query("select * from public.shop_visits"),
      /permission denied/,
    );
    await db.exec("rollback to savepoint anon_visit");
  } finally {
    await db.exec("rollback; reset role");
  }
});

test("a visit publishes one ordinary shop comment and keeps the visit and comment atomic", async () => {
  await db.exec("reset role; begin");
  try {
    const target = await scalar<string>(
      "insert into public.shops(name,name_kana,latitude,longitude) values('コメント足あと試験店','こめんとあしあとてん',35.6,139.7) returning id",
    );
    const selectedBrand = await scalar<string>(
      "insert into public.brands(name,brewery_id) values('コメント足あと銘柄',$1) returning id",
      [brewery],
    );
    const visit = "10000000-0000-4000-8000-000000008011";
    const emptyVisit = "10000000-0000-4000-8000-000000008012";
    const invalidVisit = "10000000-0000-4000-8000-000000008013";
    const record = (id: string, selected: string[], comment: string) =>
      scalar<string>(
        "select public.record_shop_visit_with_comment($1,$2,(now() at time zone 'Asia/Tokyo')::date,$3,$4)",
        [id, target, selected, comment],
      );
    await asUser(alice);
    assert.equal(await record(visit, [selectedBrand], "公開コメント"), visit);
    assert.equal(await record(visit, [selectedBrand], "公開コメント"), visit);
    assert.equal(await record(emptyVisit, [], "  "), emptyVisit);
    const summary = await scalar<{
      visits: { id: string; comment: string | null; memo: string | null }[];
    }>("select public.my_shop_visits()");
    assert.equal(
      summary.visits.find((v) => v.id === visit)?.comment,
      "公開コメント",
    );
    assert.equal(summary.visits.find((v) => v.id === visit)?.memo, null);
    assert.equal(
      summary.visits.find((v) => v.id === emptyVisit)?.comment,
      null,
    );
    await db.exec("savepoint invalid_visit_comment");
    await assert.rejects(
      record(invalidVisit, [selectedBrand], "長".repeat(1001)),
      /1000文字以内/,
    );
    await db.exec("rollback to savepoint invalid_visit_comment");
    assert.equal(
      await scalar<number>(
        "select count(*)::int from public.shop_visits where shop_id=$1",
        [target],
      ),
      2,
    );
    await asUser(null);
    assert.equal(
      await scalar<number>(
        "select count(*)::int from public.shop_comments where shop_id=$1 and comment='公開コメント'",
        [target],
      ),
      1,
    );
    await asUser(alice);
    const commentId = await scalar<string>(
      "select comment_id from public.shop_visits where id=$1",
      [visit],
    );
    await db.query(
      "select public.edit_shop_comment($1,'編集したコメント',false)",
      [commentId],
    );
    assert.equal(
      (
        await scalar<{ visits: { id: string; comment: string | null }[] }>(
          "select public.my_shop_visits()",
        )
      ).visits.find((v) => v.id === visit)?.comment,
      "編集したコメント",
    );
    await db.query(
      "select public.edit_shop_comment($1,'編集したコメント',true)",
      [commentId],
    );
    assert.equal(
      (
        await scalar<{ visits: { id: string; comment: string | null }[] }>(
          "select public.my_shop_visits()",
        )
      ).visits.find((v) => v.id === visit)?.comment,
      null,
    );
  } finally {
    await db.exec("rollback; reset role");
  }
});

test("footprints saved from the shared composer use the submission day in Japan", async () => {
  await db.exec("reset role; begin");
  try {
    const target = await scalar<string>(
      "insert into public.shops(name,name_kana,latitude,longitude) values('投稿日足あと試験','とうこうびあしあとしけん',35.6,139.7) returning id",
    );
    const visit = "10000000-0000-4000-8000-000000008021";
    await asUser(alice);
    const record = () =>
      scalar<string>("select public.record_shop_visit_today($1,$2,$3,$4)", [
        visit,
        target,
        [],
        "",
      ]);
    assert.equal(await record(), visit);
    assert.equal(await record(), visit);
    assert.equal(
      await scalar<boolean>(
        "select visited_on=(now() at time zone 'Asia/Tokyo')::date from public.shop_visits where id=$1",
        [visit],
      ),
      true,
    );
    await db.query("select public.post_shop_comment($1,'コメントのみ')", [
      target,
    ]);
    assert.equal(
      await scalar<number>(
        "select count(*)::int from public.shop_visits where shop_id=$1",
        [target],
      ),
      1,
    );
    assert.equal(
      await scalar<number>(
        "select count(*)::int from public.shop_comments where shop_id=$1",
        [target],
      ),
      1,
    );
  } finally {
    await db.exec("rollback; reset role");
  }
});
test("ledger visibility reuses history and confirmations across repeated switches", async () => {
  await db.exec("reset role; begin");
  try {
    const displayName = await scalar(
      "select name from public.users where id=$1",
      [alice],
    );
    for (const initialPrivate of [false, true]) {
      await db.exec("reset role");
      const store = await scalar(
        "insert into public.shops(name,name_kana,prefecture,city,latitude,longitude) values('公開切替酒店','こうかい','東京都','港区',35.5,139.5) returning id",
      );
      const post = await scalar("select gen_random_uuid()");
      await asUser(alice);
      await scalar(
        "select public.record_shop_post_with_progress($1,$2,true,array[$3::uuid,$4::uuid],'記帳',$5)",
        [post, store, brand, otherBrand, initialPrivate],
      );
      const audit = async () =>
        (
          await db.query<{
            id: string;
            created_at: Date;
            entity_id: string;
            action: string;
          }>(
            `select id,created_at,entity_id,action from public.change_histories
             where entity_type='shop_brand' and after_data->>'shop_id'=$1 order by id`,
            [store],
          )
        ).rows;
      const original = await audit();
      assert.equal(original.length, 2);
      let firstSightingIds: string[] | undefined;
      let secret = initialPrivate;
      for (let i = 0; i < 5; i++) {
        if (i) {
          await asUser(alice);
          await scalar(
            "select public.edit_my_shop_post($1,'記帳',true,$2,$3)",
            [post, !secret, secret],
          );
          secret = !secret;
        }
        await asUser(null);
        assert.deepEqual(await audit(), original);
        const expectedName = secret ? "匿名" : displayName;
        for (const feed of [
          "history_feed_scoped_operation_page('shop_brand',null,$1)",
          "history_feed_operation_page((now() at time zone 'Asia/Tokyo')::date,'shop_brand',null,$1)",
        ]) {
          const { rows } = await db.query<{
            id: string;
            last_id: string;
            group_count: number;
            user_name: string;
            changed_by: string | null;
            reason: string | null;
          }>(
            "select id,last_id,group_count::int,user_name,changed_by,reason from public." +
              feed,
            [store],
          );
          assert.equal(rows.length, 1);
          const group = rows[0];
          assert.equal(group.group_count, 2);
          assert.equal(group.changed_by, secret ? null : alice);
          assert.equal(group.user_name, expectedName);
          assert.equal(group.reason, null);
          const details = await db.query(
            "select id,user_name,reason from public.history_operation_group_details($1,$2) order by id",
            [group.id, group.last_id],
          );
          assert.deepEqual(
            details.rows,
            original.map((row) => ({
              id: row.id,
              user_name: expectedName,
              reason: null,
            })),
          );
        }
        await db.exec("reset role");
        const { rows: sightings } = await db.query<{
          id: string;
          is_deleted: boolean;
        }>(
          "select s.id,s.is_deleted from public.sightings s join public.shop_brands r on r.id=s.shop_brand_id where r.shop_id=$1 order by s.id",
          [store],
        );
        if (!secret && !firstSightingIds)
          firstSightingIds = sightings.map((s) => s.id);
        assert.equal(sightings.length, firstSightingIds ? 2 : 0);
        assert.deepEqual(
          sightings.map((s) => s.id),
          firstSightingIds ?? [],
        );
        assert.ok(sightings.every((s) => s.is_deleted === secret));
      }
    }
  } finally {
    await db.exec("rollback; reset role");
  }
});

test("making a post private anonymizes just its history, including date edits and creator snapshots", async () => {
  await db.exec("reset role; begin");
  try {
    const store = await scalar(
      "insert into public.shops(name,name_kana,prefecture,city,latitude,longitude) values('履歴酒店','りれき','東京都','港区',35.5,139.5) returning id",
    );
    const post = await scalar("select gen_random_uuid()");
    await asUser(bob);
    await scalar(
      "select public.set_shop_brand_status($1,$2,'available','別の利用者による登録')",
      [store, otherBrand],
    );
    await db.exec("select set_config('saketan.reason','',true)");
    await asUser(alice);
    await scalar(
      "select public.record_shop_post_with_progress($1,$2,true,array[$3::uuid,$4::uuid],'公開メモ',false)",
      [post, store, brand, otherBrand],
    );
    await scalar("select public.edit_shop_comment_date($1,'2020-01-01')", [
      post,
    ]);
    const feed = (actor: string) =>
      scalar<number>(
        "select count(*)::int from public.history_feed_scoped_operation_page('shop_brand',null,$1) where changed_by=$2",
        [store, actor],
      );
    const change = (secret: boolean) =>
      scalar("select public.edit_my_shop_post($1,'メモ',true,$2,$3)", [
        post,
        secret,
        !secret,
      ]);
    await asUser(bob);
    assert.ok((await feed(alice)) > 0);
    await scalar(
      "select public.set_shop_brand_status($1,$2,'unavailable','別の利用者の変更')",
      [store, brand],
    );
    await asUser(alice);
    await change(true);
    for (const viewer of [bob, null]) {
      await asUser(viewer);
      assert.equal(await feed(alice), 0);
      assert.ok((await feed(bob)) > 0);
      assert.equal(
        await scalar(
          "select count(*)::int from public.change_histories where entity_type='shop_brand' and after_data->>'shop_id'=$1 and (changed_by=$2::uuid or before_data->>'created_by'=($2::uuid)::text or after_data->>'created_by'=($2::uuid)::text)",
          [store, alice],
        ),
        0,
      );
      assert.equal(
        await scalar(
          "select status from public.shop_brands where shop_id=$1 and brand_id=$2 and created_by is null",
          [store, brand],
        ),
        "unavailable",
      );
      assert.equal(
        await scalar(
          "select created_by from public.shop_brands where shop_id=$1 and brand_id=$2",
          [store, otherBrand],
        ),
        bob,
      );
    }
    await asUser(alice);
    await change(false);
    assert.ok((await feed(alice)) > 0);
    assert.equal(
      await scalar(
        "select status from public.shop_brands where shop_id=$1 and brand_id=$2",
        [store, brand],
      ),
      "unavailable",
    );
    await change(true);
    assert.equal(await feed(alice), 0);
    await db.exec("reset role");
    assert.equal(
      await scalar(
        "select count(*)::int from saketan_private.ledger_history l join public.change_histories h on h.id=l.history_id where l.post_id=$1 and (h.changed_by is not null or h.reason is distinct from '匿名での銘柄追加')",
        [post],
      ),
      0,
    );
    assert.equal(
      await scalar(
        "select count(*)::int from public.change_histories where changed_by=$1 and reason='別の利用者の変更'",
        [bob],
      ),
      1,
    );
    assert.equal(
      await scalar(
        "select has_table_privilege('authenticated','saketan_private.ledger_history','SELECT')",
      ),
      false,
    );
  } finally {
    await db.exec("rollback; reset role");
  }
});

test("ledger sorts each user's saved shops and brands by bookmark date", async () => {
  await db.exec("reset role; begin");
  try {
    const secondShop = await scalar(
      "insert into public.shops(name,name_kana,prefecture,city,latitude,longitude) values('酒帳の店','しゅちょうのみせ','東京都','港区',35.5,139.5) returning id",
    );
    for (const [type, first, second] of [
      ["shop", shop, secondShop],
      ["brand", brand, otherBrand],
    ]) {
      await asUser(alice);
      for (const id of [first, second])
        await db.query("select public.set_my_interest($1,$2,true)", [type, id]);
      const saved = () => scalar<{ id: string }[]>(
        "select public.public_directory_page($1,p_sort=>'saved',p_interested=>true)->'items'",
        [type],
      );
      for (const [newer, older] of [[first, second], [second, first]]) {
        await db.exec("reset role");
        await db.query(
          "update saketan_private.interests set marked_at=now()+interval '1 day' where user_id=$1 and coalesce(shop_id,brand_id)=$2",
          [alice, newer],
        );
        await db.query(
          "update saketan_private.interests set marked_at=now() where user_id=$1 and coalesce(shop_id,brand_id)=$2",
          [alice, older],
        );
        await asUser(alice);
        assert.deepEqual((await saved()).map((item) => item.id), [newer, older]);
      }
      await asUser(bob);
      assert.deepEqual(await saved(), []);
    }
  } finally {
    await db.exec("rollback; reset role");
  }
});

test("interests and visits are private, combinable and never add ledger entries", async () => {
  await db.exec("reset role; begin");
  try {
    const store = await scalar(
      "insert into public.shops(name,name_kana,prefecture,city,latitude,longitude) values('気になる酒店','きになる','東京都','港区',35.5,139.5) returning id",
    );
    await db.query(
      "insert into public.shop_brands(shop_id,brand_id,status) values($1,$2,'available'),($1,$3,'unavailable')",
      [store, brand, otherBrand],
    );
    const bookmark = (kind: string, id: string, value = true) =>
      db.query("select public.set_my_interest($1,$2,$3)", [kind, id, value]);
    const map = (kind: string, filter = "all") =>
      scalar<number>(
        "select count(*)::int from public.search_my_interests($1,$2) where id=$3",
        [kind, filter, store],
      );
    const directory = (type: string) =>
      scalar<number>(
        "select (public.public_directory_page($1,p_interested=>true)->>'count')::int",
        [type],
      );
    const records = () =>
      scalar("select public.my_ledger_collection()->>'record_count'");
    await asUser(alice);
    const before = await records();
    await bookmark("shop", store);
    await bookmark("brand", otherBrand);
    assert.equal(await map("brand"), 0);
    await bookmark("brand", brand);
    await bookmark("brand", brand);
    assert.equal(await directory("brand"), 2);
    assert.equal(await directory("shop"), 1);
    assert.equal(await map("brand", "unvisited"), 1);
    assert.equal(await map("shop", "visited"), 0);
    await db.query("select public.set_my_shop_mark($1,null,true)", [store]);
    assert.equal(await map("brand", "visited"), 1);
    assert.equal(await map("shop", "unvisited"), 0);
    assert.equal(
      await scalar(
        "select matched_brands->0->>'id' from public.search_my_interests('brand') where id=$1",
        [store],
      ),
      brand,
    );
    await bookmark("shop", store, false);
    assert.equal(await map("shop"), 0);
    assert.equal(await map("brand", "visited"), 1);
    assert.equal(await records(), before);
    await db.exec("reset role");
    assert.equal(
      await scalar(
        "select count(*)::int from saketan_private.interests where user_id=$1 and marked_at is not null",
        [alice],
      ),
      2,
    );
    assert.equal(
      await scalar(
        "select count(*)::int from saketan_private.ledger_marks where user_id=$1 and shop_id=$2 and brand_id is null and checked and marked_at is not null",
        [alice, store],
      ),
      1,
    );
    await asUser(bob);
    assert.equal(await directory("brand"), 0);
    assert.equal(await map("brand"), 0);
    await asUser(null);
    assert.equal(await directory("shop"), 0);
    await assert.rejects(bookmark("shop", store), /permission denied/);
  } finally {
    await db.exec("rollback; reset role");
  }
});

test("personal purchase checks and footprints are independent and preserve private history", async () => {
  await db.exec("reset role; begin");
  try {
    const store = await scalar(
      "insert into public.shops(name,name_kana,prefecture,city,latitude,longitude) values('酒帳テスト店','しゅちょう','東京都','港区',35.5,139.5) returning id",
    );
    const mark = (id: string | null, checked: boolean) =>
      scalar("select public.set_my_shop_mark($1,$2,$3,true)", [store, id, checked]);
    const marks = () => scalar("select public.my_shop_marks($1)", [store]);
    await asUser(alice);
    const post = await scalar(
      "select public.record_shop_post_with_progress(gen_random_uuid(),$1,true,array[]::uuid[],'以前の記帳',true)->>'id'",
      [store],
    );
    assert.deepEqual(await marks(), { visited: true, brands: [] });
    await mark(brand, true);
    await mark(null, false);
    assert.deepEqual(await marks(), { visited: false, brands: [brand] });
    assert.equal(await scalar("select last_seen_at from public.shop_brands where shop_id=$1", [store]), null);
    const collection = await scalar<{ shops: { id: string; brand_ids: string[] }[] }>(
      "select public.my_ledger_collection()",
    );
    assert.deepEqual(collection.shops.find((s) => s.id === store)?.brand_ids, [brand]);
    await mark(null, true);
    await mark(brand, false);
    assert.deepEqual(await marks(), { visited: true, brands: [] });
    assert.equal(await scalar("select is_private from public.my_ledger_posts(false,false,false) where id=$1", [post]), true);
    // Simulate buying the same brand again after removing an older purchase.
    await db.exec("reset role");
    await db.query(
      "update saketan_private.ledger_marks set marked_at=now()-interval '1 day' where user_id=$1 and shop_id=$2 and brand_id=$3",
      [alice, store, brand],
    );
    await asUser(alice);
    await scalar(
      "select public.record_shop_post_with_progress(gen_random_uuid(),$1,false,array[$2::uuid],'',false)",
      [store, brand],
    );
    assert.deepEqual(await marks(), { visited: true, brands: [brand] });
    await asUser(bob);
    assert.deepEqual(await marks(), { visited: false, brands: [] });
  } finally {
    await db.exec("rollback; reset role");
  }
});

test("a private comment without a visit or brands is visible only in its author's ledger", async () => {
  await db.exec("reset role; begin");
  try {
    const id = "10000000-0000-4000-8000-000000008090";
    const own = () => scalar<number>(
      "select count(*)::int from public.my_ledger_posts(false,false,false) where id=$1 and is_private and not is_visited",
      [id],
    );
    await asUser(alice);
    await db.query(
      "select public.record_shop_post_with_progress($1,$2,false,'{}'::uuid[],'自分用のメモ',true)",
      [id, shop],
    );
    assert.equal(await own(), 1);
    await asUser(bob);
    assert.equal(await own(), 0);
    for (const actor of [alice, bob, null]) {
      await asUser(actor);
      assert.equal(
        await scalar("select count(*)::int from public.shop_comments where id=$1", [id]),
        0,
      );
    }
  } finally {
    await db.exec("rollback; reset role");
  }
});

test("private ledger entries share only missing listings and allow owner-only flag changes", async () => {
  await db.exec("reset role; begin");
  try {
    const store = await scalar(
      "insert into public.shops(name,name_kana,prefecture,city,latitude,longitude) values('内緒酒店','ないしょ','東京都','港区',35.5,139.5) returning id",
    );
    const sake = await scalar(
      "insert into public.brands(name) values('内緒試験酒') returning id",
    );
    const post = "10000000-0000-4000-8000-000000008085";
    const count = (from: string, id = post) =>
      scalar<number>("select count(*)::int from public." + from, [id]);
    const edit = (visit: boolean, secret: boolean, was: boolean) =>
      scalar("select public.edit_my_shop_post($1,'メモ',$2,$3,$4)", [
        post,
        visit,
        secret,
        was,
      ]);
    const record = () =>
      scalar(
        "select public.record_shop_post_with_progress($1,$2,true,array[$3::uuid],'内緒メモ',true)",
        [post, store, sake],
      );
    await asUser(alice);
    assert.deepEqual(await record(), await record());
    assert.notEqual(
      await scalar("select current_setting('saketan.private_brand',true)"),
      "true",
    );
    assert.equal(
      await count(
        "my_ledger_posts(true,false,false) where id=$1 and is_private",
      ),
      1,
    );
    assert.equal(await count("shop_post_brands where post_id=$1"), 1);
    assert.equal(
      await count("search_shops_by_footprint('visited') where id=$1", store),
      1,
    );
    assert.equal(
      await count("my_footprint_shop_ids() where shop_id=$1", store),
      1,
    );
    assert.equal(await count("shop_comments where id=$1"), 0);
    await db.exec("reset role");
    const listing = await scalar(
      "select id from public.shop_brands where shop_id=$1 and brand_id=$2 and created_by is null and status='available' and last_seen_at is null",
      [store, sake],
    );
    assert.equal(
      await count(
        "change_histories where entity_id=$1 and changed_by is null and after_data->>'created_by' is null and reason='匿名での銘柄追加'",
        listing,
      ),
      1,
    );
    assert.equal(await count("sightings where shop_brand_id=$1", listing), 0);

    for (const actor of [null, bob, admin, guest]) {
      await asUser(actor);
      assert.equal(await count("shop_comments where id=$1"), 0);
      assert.equal(await count("shop_post_brands where post_id=$1"), 0);
      assert.equal(
        await count("latest_shop_comments(array[$1::uuid])", store),
        0,
      );
      assert.equal(await count("search_public_shop_posts() where id=$1"), 0);
      if (!actor) continue;
      assert.equal(
        await count("my_ledger_posts(false,false,false) where id=$1"),
        0,
      );
      assert.equal(
        await count("my_footprint_shop_ids() where shop_id=$1", store),
        0,
      );
      for (const attempt of [
        () => edit(false, false, true),
        () => scalar("select public.edit_shop_comment($1,'公開',true)", [post]),
        () =>
          scalar("select public.edit_shop_comment_date($1,'2000-01-01')", [
            post,
          ]),
      ]) {
        await db.exec("savepoint forbidden");
        await assert.rejects(attempt(), { code: "42501" });
        await db.exec("rollback to forbidden");
      }
    }
    await asUser(alice);
    await edit(false, true, true);
    assert.equal(
      await count("my_footprint_shop_ids() where shop_id=$1", store),
      0,
    );
    assert.equal(
      await count(
        "my_ledger_posts(false,true,false) where id=$1 and is_private",
      ),
      1,
    );
    await edit(false, false, true);
    await asUser(bob);
    assert.equal(
      await count(
        "shop_comments where id=$1 and comment='メモ' and not is_visited",
      ),
      1,
    );
    assert.equal(
      await count("latest_shop_comments(array[$1::uuid])", store),
      1,
    );
    await asUser(alice);
    await edit(true, true, false);
    await db.exec("savepoint stale_edit");
    await assert.rejects(edit(false, false, false), /公開設定/);
    await db.exec("rollback to stale_edit");
    assert.equal(
      await count("my_footprint_shop_ids() where shop_id=$1", store),
      1,
    );
    assert.equal(
      await count("latest_shop_comments(array[$1::uuid])", store),
      0,
    );
    await db.exec("reset role");
    assert.equal(
      await count("sightings where shop_brand_id=$1 and is_deleted", listing),
      1,
    );
    assert.equal(
      await count("shop_brands where id=$1 and status='available'", listing),
      1,
    );
    await asUser(alice);
    await scalar("select public.edit_shop_comment($1,'メモ',true)", [post]);
    assert.equal(
      await count("my_ledger_posts(false,false,false) where id=$1"),
      0,
    );
  } finally {
    await db.exec("rollback; reset role");
  }
});

test("guest private notes survive account transfer and keep existing listings unchanged", async () => {
  await db.exec("reset role; begin");
  try {
    await db.exec("select set_config('request.jwt.claim.sub','',true)");
    const user = await scalar(
      "insert into auth.users(id,email,is_anonymous) values(gen_random_uuid(),'private-guest@example.invalid',true) returning id",
    );
    const store = await scalar(
      "insert into public.shops(name,name_kana,prefecture,city,latitude,longitude) values('内緒の店','ないしょのみせ','東京都','港区',35.5,139.5) returning id",
    );
    const listing = await scalar(
      "insert into public.shop_brands(shop_id,brand_id,status,is_active,last_seen_at) values($1,$2,'unavailable',false,'2001-01-01') returning id",
      [store, brand],
    );
    const post = "10000000-0000-4000-8000-000000008086";
    await asUser(user);
    await scalar(
      "select public.record_shop_post_with_progress($1,$2,false,array[$3::uuid],'内緒',true)",
      [post, store, brand],
    );
    const token = await scalar(
      "select public.begin_anonymous_account_transfer()",
    );
    await asUser(bob);
    await scalar("select public.claim_anonymous_account_transfer($1)", [token]);
    assert.equal(
      await scalar(
        "select is_private from public.my_ledger_posts(false,false,false) where id=$1",
        [post],
      ),
      true,
    );
    assert.equal(
      await scalar(
        "select count(*)::int from public.shop_comments where id=$1",
        [post],
      ),
      0,
    );
    await db.exec("reset role");
    assert.equal(
      await scalar(
        "select status='unavailable' and last_seen_at='2001-01-01' from public.shop_brands where id=$1",
        [listing],
      ),
      true,
    );
    assert.equal(
      await scalar(
        "select count(*)::int from public.change_histories where entity_id=$1",
        [listing],
      ),
      0,
    );
    await db.query("select set_config('saketan.keep_comments_for',$1,true)", [
      bob,
    ]);
    await db.query("delete from auth.users where id=$1", [bob]);
    assert.equal(
      await scalar(
        "select count(*)::int from public.shop_comments where id=$1",
        [post],
      ),
      0,
    );
  } finally {
    await db.exec("rollback; reset role");
  }
});

test("ledger stamps count distinct discoveries and deleting an entry retracts only its sightings", async () => {
  await db.exec("reset role; begin");
  try {
    const shop = await scalar<string>(
      "insert into public.shops(name,name_kana,prefecture,city,latitude,longitude) values('朱印試験','しゅいんしけん','島根県','松江市',35.4,133) returning id",
    );
    const brand = await scalar<string>(
      "insert into public.brands(name) values('朱印銘柄') returning id",
    );
    const record = (id: string, visit: boolean) =>
      scalar<{
        progress: {
          firstShop: boolean;
          firstPrefecture: string | null;
          newBrands: number;
          shopCount: number;
        };
      }>(
        "select public.record_shop_post_with_progress($1,$2,$3,array[$4::uuid],'')",
        [id, shop, visit, brand],
      );
    await asUser(alice);
    const first = "10000000-0000-4000-8000-000000008081";
    const repeat = "10000000-0000-4000-8000-000000008082";
    const result = await record(first, true);
    assert.equal(result.progress.firstPrefecture, "島根県");
    assert.equal(result.progress.firstShop, true);
    assert.equal(result.progress.newBrands, 1);
    assert.deepEqual(await record(first, true), result);
    assert.deepEqual((await record(repeat, true)).progress, {
      firstPrefecture: null,
      firstShop: false,
      newBrands: 0,
      shopCount: result.progress.shopCount,
    });
    await asUser(bob);
    const other = "10000000-0000-4000-8000-000000008083";
    assert.equal((await record(other, false)).progress.newBrands, 1);
    await asUser(alice);
    const createdBefore = await scalar<string>(
      "select created_at::text from public.shop_comments where id=$1",
      [first],
    );
    await db.query("select public.edit_shop_comment_date($1,'2000-01-01')", [
      first,
    ]);
    assert.equal(
      await scalar<string>(
        "select created_at::text from public.shop_comments where id=$1",
        [first],
      ),
      createdBefore,
    );
    assert.equal(
      await scalar<string>(
        "select commented_on::text from public.shop_comments where id=$1",
        [first],
      ),
      "2000-01-01",
    );
    const corrected = await scalar<any>("select public.my_footprint_posts()");
    assert.equal(
      corrected.visits.find((post: any) => post.id === first).visited_on,
      "2000-01-01",
    );
    assert.equal(
      corrected.recorded_brands
        .find((b: any) => b.id === brand)
        .encounters.at(-1).visited_on,
      "2000-01-01",
    );
    await db.exec("reset role");
    assert.equal(
      await scalar<string>(
        "select s.observed_at::text from public.shop_post_brands b join public.sightings s on s.id=b.sighting_id where b.post_id=$1",
        [first],
      ),
      "2000-01-01",
    );
    assert.notEqual(
      await scalar<string>(
        "select s.observed_at::text from public.shop_post_brands b join public.sightings s on s.id=b.sighting_id where b.post_id=$1",
        [other],
      ),
      "2000-01-01",
    );
    await asUser(alice);
    await db.query("select public.edit_shop_comment($1,'',true)", [first]);
    await db.exec("reset role");
    const deleted = (id: string) =>
      scalar<boolean>(
        "select s.is_deleted from public.shop_post_brands b join public.sightings s on s.id=b.sighting_id where b.post_id=$1",
        [id],
      );
    assert.equal(await deleted(first), true);
    assert.equal(await deleted(repeat), false);
    assert.equal(await deleted(other), false);
  } finally {
    await db.exec("rollback; reset role");
  }
});
test("unified shop posts support all seven valid content combinations and count only visited posts", async () => {
  await db.exec("reset role; begin");
  try {
    const target = await scalar<string>(
      "insert into public.shops(name,name_kana,prefecture,city,latitude,longitude) values('統合足跡試験','とうごうあしあと','東京都','台東区',35.6,139.7) returning id",
    );
    const selectedBrewery = await scalar<string>(
      "insert into public.breweries(name,name_kana,social_urls) values('統合記帳蔵','とうごうきちょうくら',array['https://www.instagram.com/ledgerbrewery/']) returning id",
    );
    await db.query(
      "insert into public.brewery_instagram_profiles(brewery_id,username,image_url) values($1,'ledgerbrewery','https://scontent.cdninstagram.com/ledgerbrewery.jpg')",
      [selectedBrewery],
    );
    await db.exec(
      "update public.instagram_profile_settings set show_publicly=true where singleton",
    );
    const selectedBrand = await scalar<string>(
      "insert into public.brands(name,brewery_id,sakenowa_rank) values('統合記帳銘柄',$1,24) returning id",
      [selectedBrewery],
    );
    const nonvisitBrand = await scalar<string>(
      "insert into public.brands(name) values('未訪問記録専用銘柄') returning id",
    );
    const visit = "10000000-0000-4000-8000-000000008041";
    const comment = "10000000-0000-4000-8000-000000008042";
    await asUser(alice);
    const record = (
      id: string,
      visited: boolean,
      body: string,
      brands: string[] = [],
    ) =>
      scalar<string>("select public.record_shop_post($1,$2,$3,$4,$5)", [
        id,
        target,
        visited,
        brands,
        body,
      ]);
    assert.equal(await record(visit, true, ""), visit);
    assert.equal(await record(visit, true, ""), visit);
    assert.equal(await record(comment, false, "コメントのみ"), comment);
    const brandOnly = "10000000-0000-4000-8000-000000008044";
    const cases = [
      [
        "10000000-0000-4000-8000-000000008045",
        true,
        "コメントあり",
        [selectedBrand],
      ],
      ["10000000-0000-4000-8000-000000008046", true, "", [selectedBrand]],
      ["10000000-0000-4000-8000-000000008047", true, "コメントあり", []],
      [
        "10000000-0000-4000-8000-000000008048",
        false,
        "コメントあり",
        [selectedBrand],
      ],
      [brandOnly, false, "", [selectedBrand, nonvisitBrand]],
    ] as const;
    for (const [id, visited, body, brands] of cases)
      assert.equal(await record(id, visited, body, [...brands]), id);
    assert.equal(
      await record(brandOnly, false, "", [selectedBrand, nonvisitBrand]),
      brandOnly,
    );
    await db.query("select public.edit_shop_comment($1,'説明を追加',false)", [
      brandOnly,
    ]);
    await db.query("select public.edit_shop_comment($1,'',false)", [brandOnly]);
    assert.equal(
      await scalar("select comment from public.shop_comments where id=$1", [
        brandOnly,
      ]),
      "",
    );
    assert.equal(
      await scalar(
        "select count(*)::int from public.shop_post_brands where post_id=$1",
        [brandOnly],
      ),
      2,
    );
    await db.exec("set constraints all immediate");
    const summary = await scalar<any>("select public.my_footprint_posts()");
    assert.equal(
      summary.visits.filter((v: any) => v.shop_id === target).length,
      4,
    );
    const recordedBrand = summary.recorded_brands.find(
      (b: any) => b.id === selectedBrand,
    );
    assert.equal(recordedBrand.sakenowa_rank, 24);
    assert.deepEqual(recordedBrand.breweries.social_urls, [
      "https://www.instagram.com/ledgerbrewery/",
    ]);
    assert.equal(
      recordedBrand.breweries.instagram_profile.username,
      "ledgerbrewery",
    );
    assert.equal(recordedBrand.encounters.length, 4);
    assert.equal(summary.brand_count, summary.recorded_brands.length);
    assert.equal(
      summary.recorded_brands.find((b: any) => b.id === nonvisitBrand)
        .encounters.length,
      1,
    );
    assert.equal(recordedBrand.encounters[0].shop_active, true);
    assert.equal(typeof recordedBrand.encounters[0].created_at, "string");
    assert.equal(
      await scalar<number>(
        "select count(*)::int from public.my_footprint_shop_ids() where shop_id=$1",
        [target],
      ),
      1,
    );
    assert.equal(
      await scalar<number>(
        "select count(*)::int from public.shop_comments where shop_id=$1 and not is_deleted",
        [target],
      ),
      7,
    );
    await db.exec("savepoint blank_comment");
    await assert.rejects(
      record("10000000-0000-4000-8000-000000008043", false, " "),
    );
    await db.exec("rollback to blank_comment");
    await db.exec("savepoint empty_edit");
    await assert.rejects(
      db.query("select public.edit_shop_comment($1,'',false)", [comment]),
    );
    await db.exec("rollback to empty_edit");
    await asUser(null);
    const searchCount = (
      query: string,
      prefecture: string | null,
      city: string | null,
      visitFilter = "all",
    ) =>
      scalar<number>(
        "select count(*)::int from public.search_public_shop_posts($1,$2,$3,$4) where shop_id=$5",
        [query, prefecture, city, visitFilter, target],
      );
    assert.equal(await searchCount("", null, null, "all"), 7);
    assert.equal(await searchCount("", null, null, "recorded"), 6);
    assert.equal(await searchCount("コメントのみ", null, null, "all"), 1);
    assert.equal(await searchCount("コメントのみ", null, null, "recorded"), 0);
    assert.equal(
      await searchCount("統合記帳銘柄", "東京都", "台東区", "recorded"),
      4,
    );
    await asUser(alice);
    await db.query("select public.edit_shop_comment($1,'コメントのみ',true)", [
      comment,
    ]);
    await asUser(null);
    assert.equal(await searchCount("とうごうあしあと", null, null), 6);
    assert.equal(await searchCount("統合記帳銘柄", null, null), 4);
    assert.equal(
      await searchCount("とうごうきちょうくら", "東京都", "台東区"),
      4,
    );
    assert.equal(await searchCount("統合足跡試験 コメントあり", null, null), 3);
    assert.equal(
      await searchCount("統合記帳銘柄", "東京都", null, "visited"),
      2,
    );
    assert.equal(
      await searchCount("統合記帳銘柄", "東京都", null, "unvisited"),
      2,
    );
    assert.equal(await searchCount("", "東京都", "新宿区"), 0);
    assert.equal(await searchCount("コメントのみ", null, null), 0);
    await asUser(alice);
    await record("10000000-0000-4000-8000-000000008049", false, "一般コメント");
    await asUser(admin);
    await record(
      "10000000-0000-4000-8000-000000008050",
      false,
      "管理メッセージ",
    );
    await record("10000000-0000-4000-8000-000000008051", true, "管理者の訪問");
    await record(
      "10000000-0000-4000-8000-000000008052",
      false,
      "管理者の銘柄記録",
      [selectedBrand],
    );
    await asUser(null);
    const filterCount = (
      footprint: boolean,
      brands: boolean,
      excludeAdmin: boolean,
      query = "",
    ) =>
      scalar<number>(
        "select count(*)::int from public.search_public_shop_posts($1,'東京都','台東区',$2,$3,$4) where shop_id=$5",
        [query, footprint, brands, excludeAdmin, target],
      );
    assert.equal(await filterCount(true, true, true), 8);
    assert.equal(await filterCount(true, false, true), 5);
    assert.equal(await filterCount(false, true, true), 5);
    assert.equal(await filterCount(false, false, true), 9);
    assert.equal(await filterCount(false, false, false), 10);
    assert.equal(await filterCount(false, false, true, "管理メッセージ"), 0);
    assert.equal(await filterCount(false, false, false, "管理メッセージ"), 1);
    assert.equal(await filterCount(false, false, true, "一般コメント"), 1);
    assert.equal(await filterCount(true, true, true, "管理者"), 2);
    await asUser(alice);
    await db.query("select public.edit_shop_comment($1,'',true)", [brandOnly]);
    const afterDeletion = await scalar<any>(
      "select public.my_footprint_posts()",
    );
    assert.equal(afterDeletion.visit_count, summary.visit_count);
    assert.equal(afterDeletion.brand_count, summary.brand_count - 1);
    assert.equal(
      afterDeletion.recorded_brands.some((b: any) => b.id === nonvisitBrand),
      false,
    );
    assert.equal(
      afterDeletion.recorded_brands.find((b: any) => b.id === selectedBrand)
        .encounters.length,
      3,
    );
  } finally {
    await db.exec("rollback; reset role");
  }
});
test("switching avatar styles preserves the uploaded image and can restore it", async () => {
  await db.exec("reset role; begin");
  try {
    const image = "data:image/png;base64,AA==";
    await asUser(alice);
    await db.query("select public.save_my_avatar('custom',$1)", [image]);
    for (const mode of ["default", "provider", "custom"]) {
      await db.query("select public.save_my_avatar($1,null)", [mode]);
      assert.equal(
        await scalar("select avatar_mode from public.users where id=$1", [
          alice,
        ]),
        mode,
      );
      assert.equal(
        await scalar("select custom_avatar from public.users where id=$1", [
          alice,
        ]),
        image,
      );
    }
    await asUser(guest);
    await db.exec("savepoint anonymous_avatar");
    await assert.rejects(
      db.query("select public.save_my_avatar('default',null)"),
    );
    await db.exec("rollback to anonymous_avatar");
  } finally {
    await db.exec("rollback; reset role");
  }
});

test("anonymous ledger records, filters, edits and transfers are scoped to their owner", async () => {
  await db.exec("reset role; begin");
  try {
    const anonymousId = await scalar<string>(
      "insert into auth.users(id,email,is_anonymous) values(gen_random_uuid(),'ledger-guest@example.invalid',true) returning id",
    );
    const target = await scalar<string>(
      "insert into public.shops(name,name_kana,prefecture,city,latitude,longitude) values('匿名酒帳試験','とくめいしゅちょうしけん','東京都','台東区',35.6,139.7) returning id",
    );
    const postId = "10000000-0000-4000-8000-000000008051";
    await asUser(anonymousId);
    const record = (id: string) =>
      scalar<string>("select public.record_shop_post($1,$2,true,$3,'')", [
        id,
        target,
        [brand],
      ]);
    assert.equal(await record(postId), postId);
    assert.equal(await record(postId), postId);
    assert.equal(
      await scalar(
        "select posted_anonymously from public.shop_comments where id=$1",
        [postId],
      ),
      true,
    );
    const summary = await scalar<{ shop_count: number; brand_count: number }>(
      "select public.my_footprint_posts()",
    );
    assert.equal(summary.shop_count, 1);
    assert.equal(summary.brand_count, 1);
    assert.equal(
      await scalar("select shop_id from public.my_footprint_shop_ids()"),
      target,
    );
    assert.equal(
      await scalar(
        "select count(*)::int from public.search_shops_by_footprint('visited') where id=$1",
        [target],
      ),
      1,
    );
    await db.exec("savepoint anonymous_rate_limit");
    await assert.rejects(record("10000000-0000-4000-8000-000000008052"), {
      code: "PT429",
    });
    await db.exec("rollback to anonymous_rate_limit");
    await db.query("select public.edit_shop_comment($1,'購入記録',false)", [
      postId,
    ]);
    const token = await scalar(
      "select public.begin_anonymous_account_transfer()",
    );
    await asUser(bob);
    assert.equal(
      await scalar(
        "select count(*)::int from public.my_footprint_shop_ids() where shop_id=$1",
        [target],
      ),
      0,
    );
    await db.exec("savepoint other_user_edit");
    await assert.rejects(
      db.query("select public.edit_shop_comment($1,'変更',false)", [postId]),
      { code: "42501" },
    );
    await db.exec("rollback to other_user_edit");
    await scalar("select public.claim_anonymous_account_transfer($1)", [token]);
    assert.equal(
      await scalar(
        "select count(*)::int from public.my_footprint_shop_ids() where shop_id=$1",
        [target],
      ),
      1,
    );
    assert.equal(
      await scalar("select user_id from public.shop_comments where id=$1", [
        postId,
      ]),
      bob,
    );
    assert.equal(
      await scalar(
        "select posted_anonymously from public.shop_comments where id=$1",
        [postId],
      ),
      false,
    );
    await db.query("select public.edit_shop_comment($1,'購入記録',true)", [
      postId,
    ]);
    assert.equal(
      await scalar(
        "select count(*)::int from public.my_footprint_shop_ids() where shop_id=$1",
        [target],
      ),
      0,
    );
    await db.exec("set constraints all immediate");
  } finally {
    await db.exec("rollback");
  }
});
