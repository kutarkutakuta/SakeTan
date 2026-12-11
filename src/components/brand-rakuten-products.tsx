"use client";

import { ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import type { RakutenProduct } from "@/lib/rakuten-products";

export function BrandRakutenProducts({
  brand,
  brewery,
}: {
  brand: string;
  brewery?: string;
}) {
  const [products, setProducts] = useState<RakutenProduct[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ brand });
    if (brewery) params.set("brewery", brewery);
    void fetch("/api/rakuten/products?" + params, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const result: { products: RakutenProduct[] } = await response.json();
        if (!controller.signal.aborted) setProducts(result.products);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [brand, brewery]);

  if (!products.length) return null;

  return (
    <section
      className="master-related-section rakuten-product-section"
      aria-labelledby="brand-rakuten-heading"
    >
      <div className="rakuten-product-heading">
        <h2 id="brand-rakuten-heading">楽天市場の商品</h2>
        <span>広告・アフィリエイトリンク</span>
      </div>
      <ul className="master-related-cards rakuten-product-cards">
        {products.map((product) => (
          <li key={product.id}>
            <a href={product.url} target="_blank" rel="sponsored noopener">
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
              <span>{product.name}</span>
              <ExternalLink size={15} aria-hidden="true" />
            </a>
          </li>
        ))}
      </ul>
      <p className="rakuten-product-credit">
        <a href="https://developers.rakuten.com/" target="_blank">
          Supported by Rakuten Developers
        </a>
      </p>
    </section>
  );
}
