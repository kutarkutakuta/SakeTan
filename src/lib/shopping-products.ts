import { shoppingAdsVisible } from "./shopping-ad-settings";
import {
  rakutenShoppingSettings,
  searchRakutenProducts,
} from "./rakuten-products";
import {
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
  let stores: ShoppingStore[] = [];
  if (yahoo) stores.push("yahoo");
  if (rakuten) stores.push("rakuten");
  if (stores.length && !(await shoppingAdsVisible(env, local))) stores = [];

  const params = new URL(request.url).searchParams;
  const requestedStore = params.get("store");
  const store =
    (requestedStore === "yahoo" || requestedStore === "rakuten") &&
    stores.includes(requestedStore)
      ? requestedStore
      : (stores[0] ?? null);
  const result: ShoppingProductsResult = { stores, store, products: [] };
  const reply = (status = 200) =>
    Response.json(result, { status, headers: { "Cache-Control": "no-store" } });
  if (!store) return reply();
  if (params.get("scope") === "availability") return reply();

  const search = shoppingSearchTerms(params);
  if (!search) return reply(400);
  if (!search.keyword) return reply();
  try {
    if (store === "yahoo" && yahoo)
      result.products = await searchYahooProducts(search, yahoo);
    if (store === "rakuten" && rakuten)
      result.products = await searchRakutenProducts(search, rakuten);
    return reply();
  } catch {
    return reply(502);
  }
}
