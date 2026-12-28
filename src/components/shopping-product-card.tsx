import { ExternalLink } from "lucide-react";
import {
  shoppingProductDetails,
  type ShoppingProduct,
  type ShoppingStore,
} from "@/lib/shopping-product-search";

const yen = new Intl.NumberFormat("ja-JP", {
  style: "currency",
  currency: "JPY",
});

export function YahooShoppingCredit() {
  return (
    <span style={{ margin: "15px 15px 15px 15px" }}>
      <a href="https://developer.yahoo.co.jp/sitemap/">
        Webサービス by Yahoo! JAPAN
      </a>
    </span>
  );
}

export function ProductCard({
  brand,
  store,
  product,
}: {
  brand?: string;
  store: ShoppingStore;
  product: ShoppingProduct;
}) {
  const { kind, volume } = product.sakewareKind
    ? {}
    : shoppingProductDetails(product.name);
  const isGift = store === "satofull";
  const bottles =
    store === "minsaka"
      ? product.name.normalize("NFKC").match(/(\d+)\s*本/u)?.[1]
      : undefined;
  return (
    <li>
      <a
        href={product.url}
        target="_blank"
        rel={product.affiliate ? "sponsored nofollow noopener" : "noopener"}
      >
        {product.image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={product.image}
            alt=""
            width={56}
            height={56}
            loading="lazy"
          />
        )}
        <span className="shopping-product-info">
          <span className="shopping-product-details">
            <strong className="shopping-product-brand">
              {product.sakewareKind ?? brand}
            </strong>
            {kind && <span>{kind}</span>}
            {volume ? (
              <span>
                {volume}
                {bottles && ` × ${bottles}本`}
              </span>
            ) : (
              !isGift &&
              !product.sakewareKind && <span>容量は販売ページで確認</span>
            )}
            <span className="shopping-product-price">
              {isGift && product.price !== undefined
                ? "寄付金額 " + product.price.toLocaleString("ja-JP") + "円"
                : product.price === undefined
                  ? "価格は販売ページで確認"
                  : yen.format(product.price)}
            </span>
          </span>
          <span className="shopping-product-name">{product.name}</span>
        </span>
        <ExternalLink size={15} aria-hidden="true" />
        {product.impressionUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className="shopping-impression"
            src={product.impressionUrl}
            alt=""
            width={1}
            height={1}
          />
        )}
      </a>
    </li>
  );
}
