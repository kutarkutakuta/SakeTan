import { shoppingAdsVisible } from "./shopping-ad-settings";
import { ledgerBanners } from "./ledger-banner";
import { nainsSettings, searchNainsProducts } from "./nains-products";
import {
  rakutenShoppingSettings,
  searchRakutenProducts,
} from "./rakuten-products";
import {
  nainsStores,
  shoppingProductPageSize,
  shoppingSearchTerms,
  type ShoppingProductsResult,
  type ShoppingStore,
} from "./shopping-product-search";
import {
  searchYahooProducts,
  yahooShoppingSettings,
} from "./yahoo-shopping-products";

export async function shoppingProducts(
  request: Request,
  env: Record<string, unknown>,
  local = false,
) {
  const yahoo = yahooShoppingSettings(env);
  const rakuten = rakutenShoppingSettings(env);
  const nains = nainsStores.flatMap((name) => nainsSettings(env, name) ?? []);
  let stores: ShoppingStore[] = [];
  if (yahoo) stores.push("yahoo");
  if (rakuten) stores.push("rakuten");
  for (const settings of nains) stores.push(settings.store);
  const params = new URL(request.url).searchParams;
  const scope = params.get("scope");
  let banners =
    scope === "ledger" || scope === "banner" ? ledgerBanners(env) : undefined;
  if ((stores.length || banners) && !(await shoppingAdsVisible(env, local))) {
    stores = [];
    banners = undefined;
  }
  const requestedStore = params.get("store");
  const store =
    stores.find((value) => value === requestedStore) ?? stores[0] ?? null;
  const result: ShoppingProductsResult = { stores, store, products: [] };
  const reply = (status = 200) =>
    Response.json(result, { status, headers: { "Cache-Control": "no-store" } });
  if (banners) result.banners = banners;
  if (!store || scope === "availability" || scope === "banner") return reply();
  if (scope === "sakeware" || scope === "ledger") {
    if (store !== "yahoo" || !yahoo) return reply();
    try {
      const products = await searchYahooProducts("sakeware", yahoo);
      result.products =
        scope === "ledger"
          ? products
          : products.slice(0, shoppingProductPageSize);
      return reply();
    } catch {
      return reply(banners ? 200 : 502);
    }
  }

  const search = shoppingSearchTerms(params);
  if (!search) return reply(400);
  if (!search.keyword) return reply();
  const limit =
    params.get("view") === "detail"
      ? shoppingProductPageSize * 2
      : shoppingProductPageSize;
  // Share the visibility check, but keep each provider's results and failures separate.
  const include = params.getAll("include");
  const selected = nains.find((provider) => provider.store === store);
  const extras = nains.filter(
    (provider) => provider !== selected && include.includes(provider.store),
  );
  const [primary, ...additional] = await Promise.allSettled([
    store === "yahoo" && yahoo
      ? searchYahooProducts(search, yahoo)
      : store === "rakuten" && rakuten
        ? searchRakutenProducts(search, rakuten)
        : selected
          ? searchNainsProducts(search, selected)
          : [],
    ...extras.map((provider) => searchNainsProducts(search, provider)),
  ]);
  additional.forEach((response, i) => {
    if (response.status === "fulfilled" && response.value.length)
      result[`${extras[i].store}Products`] = response.value.slice(0, limit);
  });
  if (primary.status === "rejected") return reply(502);
  result.products = primary.value.slice(0, limit);
  return reply();
}
