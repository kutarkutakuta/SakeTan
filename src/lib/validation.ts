import { z } from "zod";
import { todayJapan } from "./utils";
import { prefectures } from "./brand-index";
import { socialPlatform, socialLinkSlots } from "./social-links";
import {
  hasShopPostContent,
  SHOP_COMMENT_MAX_LENGTH,
} from "./shop-post-content";
const optionalText = z.string().trim().max(150).nullable();
const shopCommentLengthMessage = `コメントは${SHOP_COMMENT_MAX_LENGTH}文字以内で入力してください`;
const shopCommentText = z
  .string()
  .trim()
  .max(SHOP_COMMENT_MAX_LENGTH, shopCommentLengthMessage);
const prefecture = z.enum(prefectures);
export const placeIconUrl = z
  .string()
  .trim()
  .max(2048)
  .url()
  .refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      url.href.length <= 2048
    );
  }, "HTTPSの画像URLを指定してください")
  .transform((value) => new URL(value).href)
  .nullable()
  .optional();
export const websiteUrlSchema = z.union([
  z
    .url()
    .refine(
      (v) => /^https?:\/\//.test(v),
      "http または https のURLを入力してください",
    ),
  z.null(),
]);
const socialLinks = z
  .array(z.string().trim().max(2048))
  .max(socialLinkSlots, "SNSのURLは3件まで登録できます")
  .superRefine((urls, context) => {
    const platforms = urls.map(socialPlatform);
    if (platforms.includes(null))
      context.addIssue({
        code: "custom",
        message: "SNSにはX・Instagram・FacebookのURLを入力してください",
      });
    else if (new Set(platforms).size !== platforms.length)
      context.addIssue({
        code: "custom",
        message: "同じSNSのURLは1件まで登録できます",
      });
  })
  .transform((urls) => urls.map((url) => new URL(url).href));
export const masterSchemas = {
  brewery: z
    .object({
      name: z.string().trim().min(1).max(150),
      name_kana: optionalText,
      prefecture: optionalText,
      website_url: websiteUrlSchema,
      social_urls: socialLinks.optional(),
      is_active: z.boolean().optional(),
    })
    .strict(),
  brand: z
    .object({
      name: z.string().trim().min(1).max(150),
      name_kana: optionalText,
      brewery_id: z.uuid().nullable(),
      is_active: z.boolean().optional(),
    })
    .strict(),
  shop: z
    .object({
      name: z.string().trim().min(1).max(150),
      name_kana: z.string().trim().min(1).max(150),
      prefecture: optionalText,
      city: optionalText,
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      google_place_id: optionalText,
      official_website_url: websiteUrlSchema.optional(),
      online_shop_url: websiteUrlSchema.optional(),
      social_urls: socialLinks.optional(),
      seeking_brand_info: z.boolean().optional(),
      geocode_source: z.literal("google").optional(),
      geocode_precision: z
        .enum([
          "ROOFTOP",
          "RANGE_INTERPOLATED",
          "GEOMETRIC_CENTER",
          "APPROXIMATE",
          "PLACE",
          "USER_ADJUSTED",
        ])
        .optional(),
      is_active: z.boolean().optional(),
    })
    .refine(
      (value) =>
        Boolean(value.geocode_source) === Boolean(value.geocode_precision),
      "位置情報の取得元を確認してください",
    )
    .strict(),
};
export const observedDate = z.iso
  .date()
  .refine(
    (value) => value <= todayJapan(),
    "見つけた日は今日以前の日付を入力してください",
  );
export const actionSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("interest"),
    type: z.enum(["shop", "brand"]),
    id: z.uuid(),
    checked: z.boolean(),
  }),
  z.object({
    kind: z.literal("shop_mark"),
    shop_id: z.uuid(),
    brand_id: z.uuid().nullable(),
    checked: z.boolean(),
    add_listing: z.boolean().default(false),
  }),
  z
    .object({
      kind: z.literal("shop_post"),
      is_visited: z.boolean(),
      is_private: z.boolean().default(false),
      id: z.uuid(),
      shop_id: z.uuid(),
      brand_ids: z.array(z.uuid()),
      comment: shopCommentText,
    })
    .refine(
      (post) =>
        hasShopPostContent(
          post.is_visited,
          post.brand_ids.length,
          post.comment,
        ),
      "足跡、銘柄、コメントのいずれかを入力してください",
    ),
  z.object({
    kind: z.literal("shop_brand_info"),
    shop_id: z.uuid(),
    seeking_brand_info: z.boolean(),
  }),
  z.object({
    kind: z.literal("brand_application_approve"),
    brand_id: z.uuid(),
    data: masterSchemas.brand.extend({
      brewery_id: z.uuid(),
      is_active: z.literal(true).optional(),
    }),
    reason: z.string().trim().max(500).nullable().default(null),
  }),
  z.object({
    kind: z.literal("post"),
    shop_id: z.uuid(),
    brand_id: z.uuid(),
    observed_at: observedDate,
    comment: z.null(),
  }),
  z.object({
    kind: z.literal("sighting"),
    id: z.uuid(),
    observed_at: observedDate,
    comment: z.string().trim().max(1000).nullable(),
    is_deleted: z.boolean(),
  }),
  z.object({
    kind: z.literal("admin_remove_shop_brand"),
    shop_id: z.uuid(),
    brand_id: z.uuid(),
  }),
  z.object({
    kind: z.literal("shop_brand_status"),
    shop_id: z.uuid(),
    brand_id: z.uuid(),
    status: z.enum(["available", "unavailable", "incorrect"]),
    reason: z.string().trim().max(500).nullable(),
  }),
  z.object({
    kind: z.literal("brand_application"),
    name: z.string().trim().min(1).max(150),
    name_kana: optionalText,
    brewery_id: z.uuid().nullable(),
    brewery_name: z.string().trim().min(1).max(150),
    reason: z.string().trim().max(500).nullable(),
    shop_id: z.uuid(),
  }),
  z.object({
    kind: z.literal("brand_application_review"),
    brand_id: z.uuid(),
    action: z.enum(["approve", "register_brewery", "merge", "reject"]),
    target_brand_id: z.uuid().nullable(),
    brewery_id: z.uuid().nullable(),
    brewery_name: z.string().trim().min(1).max(150).nullable(),
    brewery_name_kana: optionalText,
    brewery_prefecture: prefecture.nullable(),
    brewery_website_url: websiteUrlSchema,
  }),
  z.object({
    kind: z.literal("shop_comment"),
    shop_id: z.uuid(),
    comment: shopCommentText.min(1),
  }),
  z
    .object({
      kind: z.literal("shop_comment_edit"),
      id: z.uuid(),
      comment: z.string().trim().max(1000),
      is_deleted: z.boolean(),
    })
    .refine(
      ({ comment, is_deleted }) =>
        is_deleted || comment.length <= SHOP_COMMENT_MAX_LENGTH,
      { path: ["comment"], message: shopCommentLengthMessage },
    ),
  z.object({
    kind: z.literal("shop_post_edit"),
    id: z.uuid(),
    comment: shopCommentText,
    is_visited: z.boolean(),
    is_private: z.boolean(),
    was_private: z.boolean(),
  }),
  z.object({
    kind: z.literal("shop_comment_date"),
    id: z.uuid(),
    commented_on: observedDate,
  }),
  z.object({
    kind: z.literal("master"),
    type: z.enum(["shop", "brand", "brewery"]),
    id: z.uuid().nullable(),
    data: z.record(z.string(), z.unknown()),
    breweryIconUrl: placeIconUrl,
    shopIconUrl: placeIconUrl,
    shopSharing: z
      .object({
        sourceId: z.uuid().nullable(),
        shared: z.boolean(),
        keep: z.boolean(),
        revision: z.uuid().nullable(),
      })
      .optional(),
    reason: z.string().trim().max(500).nullable(),
  }),
  z.object({
    kind: z.literal("master_kana"),
    type: z.enum(["brand", "brewery"]),
    id: z.uuid(),
    name_kana: optionalText,
    reason: z.string().trim().max(500).nullable(),
  }),
  z.object({ kind: z.literal("restore"), id: z.uuid() }),
  z.object({
    kind: z.literal("restore_entity"),
    type: z.enum(["shop", "brand", "brewery"]),
    entity_id: z.uuid(),
    id: z.uuid(),
  }),
  z.object({ kind: z.literal("restore_master_kana"), id: z.uuid() }),
  z.object({
    kind: z.literal("shop_brand_copy"),
    source_shop_id: z.uuid(),
    target_shop_ids: z.array(z.uuid()).min(1).max(10),
  }),
  z.object({
    kind: z.literal("avatar"),
    mode: z.enum(["provider", "default", "custom"]),
    image: z.string().max(150000).nullable(),
  }),
  z.object({
    kind: z.literal("profile"),
    name: z.string().trim().min(1).max(30),
  }),
]);
