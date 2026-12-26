import type { MapBrand, ShopBrandPreview } from "@/lib/shop-api";
import { BrandTag } from "@/components/brand-tag";

export function ShopBrandTags({
  brands,
  expanded,
  loading,
  onBrandSelect,
  onToggle,
  preview,
  shopId,
}: {
  brands?: MapBrand[];
  expanded: boolean;
  loading: boolean;
  onBrandSelect: (brand: MapBrand) => void;
  onToggle: () => void;
  preview?: ShopBrandPreview;
  shopId: string;
}) {
  const contentId = `shop-brands-${shopId}`;
  if (!brands?.length)
    return preview ? (
      <span className="shop-card-empty">取扱銘柄は未登録</span>
    ) : null;

  return (
    <div className="shop-card-brands" id={contentId}>
      {brands.map((brand) => (
        <BrandTag
          key={brand.id}
          brand={brand}
          onClick={() => onBrandSelect(brand)}
        />
      ))}
      {preview && preview.total > 10 && (
        <button
          type="button"
          className="shop-card-more"
          disabled={loading}
          aria-expanded={expanded}
          aria-controls={contentId}
          aria-label={
            expanded
              ? "取扱銘柄を折りたたむ"
              : `ほか${preview.total - 10}銘柄を表示`
          }
          onClick={onToggle}
        >
          {loading
            ? "読み込み中…"
            : expanded
              ? "閉じる"
              : `ほか${preview.total - 10}銘柄`}
        </button>
      )}
    </div>
  );
}
