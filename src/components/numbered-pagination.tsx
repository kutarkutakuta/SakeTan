"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

export function getPageNumbers(
  page: number,
  pageCount: number,
  nearbyCount: number,
) {
  const firstNearbyPage = Math.max(
    1,
    Math.min(page - Math.floor(nearbyCount / 2), pageCount - nearbyCount + 1),
  );
  return [
    ...new Set([
      1,
      ...Array.from(
        { length: Math.min(nearbyCount, pageCount) },
        (_, index) => firstNearbyPage + index,
      ),
      pageCount,
    ]),
  ];
}

export function NumberedPagination({
  page,
  count,
  pageSize,
  label,
  onChange,
}: {
  page: number;
  count: number;
  pageSize: number;
  label: string;
  onChange: (page: number) => void;
}) {
  const pages = Math.ceil(count / pageSize);
  if (pages <= 1) return null;
  const numbers = getPageNumbers(page, pages, pages <= 5 ? pages : 3);
  return (
    <nav className="directory-paging" aria-label={`${label}のページ切り替え`}>
      {page > 1 ? (
        <button
          type="button"
          className="button small ghost directory-page-step"
          aria-label="前のページ"
          onClick={() => onChange(page - 1)}
        >
          <ChevronLeft size={17} aria-hidden="true" />
          <span>前へ</span>
        </button>
      ) : (
        <span />
      )}
      <div className="directory-page-numbers">
        {numbers.map((number, index) => (
          <span className="directory-page-number-group" key={number}>
            {index > 0 && number - numbers[index - 1] > 1 && (
              <span className="directory-page-gap" aria-hidden="true">
                …
              </span>
            )}
            {number === page ? (
              <span
                className="directory-page-number"
                aria-current="page"
                aria-label={`${number}ページ、全${pages}ページ`}
              >
                {number}
              </span>
            ) : (
              <button
                type="button"
                className="directory-page-number"
                aria-label={`${number}ページ`}
                onClick={() => onChange(number)}
              >
                {number}
              </button>
            )}
          </span>
        ))}
      </div>
      {page < pages ? (
        <button
          type="button"
          className="button small ghost directory-page-step"
          aria-label="次のページ"
          onClick={() => onChange(page + 1)}
        >
          <span>次へ</span>
          <ChevronRight size={17} aria-hidden="true" />
        </button>
      ) : (
        <span />
      )}
    </nav>
  );
}
