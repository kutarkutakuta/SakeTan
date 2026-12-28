"use client";

import { Fragment, useState, type ReactNode } from "react";
import { CalendarDays, Pencil, Trash2 } from "lucide-react";
import { LedgerOptions, LedgerPrivateIcon } from "./ledger-options";
import dynamic from "next/dynamic";
import { FootprintIcon } from "@/components/footprint-icon";
import { errorMessage, mutate } from "@/lib/client";
import { masterDetailHref, masterDetailPath } from "@/lib/master-navigation";
import type { ShopComment } from "@/lib/types";
import { UserAvatar } from "./user-avatar";
import { BrandTag } from "./brand-tag";
import { BrandCardArt } from "./brand-card-art";
import { ShopCardArt } from "./shop-card-art";
import { compareShopBrands } from "@/lib/shop-brand-order";
import { CommentText } from "@/components/comment-text";
import { ToastOnMount } from "./toast-provider";
import { todayJapan } from "@/lib/utils";
import {
  hasShopPostContent,
  SHOP_COMMENT_MAX_LENGTH,
  shopPostActionText,
} from "@/lib/shop-post-content";

const LedgerDateEditor = dynamic(() => import("./ledger-date-editor"), {
  ssr: false,
});

export function ShopComments({
  comments,
  userId = null,
  admin = false,
  authorInHeader = true,
  showBrandIcons = false,
  cardLayout = false,
  personalLedger = false,
  insertAfter,
  highlightedPostId,
  onChanged,
}: {
  comments: ShopComment[];
  userId?: string | null;
  admin?: boolean;
  authorInHeader?: boolean;
  showBrandIcons?: boolean;
  cardLayout?: boolean;
  personalLedger?: boolean;
  insertAfter?: Readonly<Partial<Record<number, ReactNode>>>;
  highlightedPostId?: string;
  onChanged?: (countDelta: number) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [options, setOptions] = useState({
    visited: false,
    privatePost: false,
  });
  const [editingDate, setEditingDate] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  async function updateComment(item: ShopComment, remove = false) {
    const own = userId !== null && userId === item.user_id;
    const changeOptions =
      own &&
      !remove &&
      (options.visited !== Boolean(item.is_visited) ||
        options.privatePost ||
        Boolean(item.is_private));
    if (
      !onChanged ||
      busy ||
      (!remove &&
        (editText.trim().length > SHOP_COMMENT_MAX_LENGTH ||
          !hasShopPostContent(
            options.visited,
            item.shop_post_brands?.length ?? 0,
            editText,
          )))
    )
      return;
    setBusy(true);
    setFeedback("");
    setError("");
    try {
      await mutate(
        changeOptions
          ? {
              kind: "shop_post_edit",
              id: item.id,
              comment: editText.trim(),
              is_visited: options.visited,
              is_private: options.privatePost,
              was_private: Boolean(item.is_private),
            }
          : {
              kind: "shop_comment_edit",
              id: item.id,
              comment: remove ? item.comment : editText.trim(),
              is_deleted: remove,
            },
      );
      setEditing(null);
      setFeedback(remove ? "投稿を削除しました" : "投稿を変更しました");
      onChanged(
        remove || (!personalLedger && changeOptions && options.privatePost)
          ? -1
          : 0,
      );
    } catch (reason) {
      setError(
        errorMessage(
          reason,
          remove ? "削除できませんでした" : "変更できませんでした",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  async function updateDate(item: ShopComment, date: string) {
    if (!onChanged || busy || !date || date > todayJapan()) return;
    setBusy(true);
    setFeedback("");
    setError("");
    try {
      await mutate({
        kind: "shop_comment_date",
        id: item.id,
        commented_on: date,
      });
      setEditingDate(null);
      setFeedback("記帳日を変更しました");
      onChanged(0);
    } catch (reason) {
      setError(errorMessage(reason, "記帳日を変更できませんでした"));
    } finally {
      setBusy(false);
    }
  }

  const highlightedIndex = highlightedPostId
    ? comments.findIndex((comment) => comment.id === highlightedPostId)
    : -1;
  const orderedComments =
    highlightedIndex > 0
      ? [
          comments[highlightedIndex],
          ...comments.slice(0, highlightedIndex),
          ...comments.slice(highlightedIndex + 1),
        ]
      : comments;

  return (
    <div className="comments-list">
      {feedback && <ToastOnMount message={feedback} />}
      {error && <ToastOnMount message={error} tone="error" />}
      {orderedComments.map((item, index) => {
        const brands = (item.shop_post_brands ?? [])
          .flatMap(({ brands }) => (brands ? [brands] : []))
          .sort(compareShopBrands);
        const brandCount = item.shop_post_brands?.length ?? 0;
        const isVisited = item.is_visited === true;
        const automaticAction = item.comment.trim()
          ? null
          : shopPostActionText(isVisited, brandCount);
        const anonymous = item.posted_anonymously || !item.user_id;
        const authorName = anonymous
          ? "名無しの吞兵衛"
          : (item.users?.name ?? "名無しの吞兵衛");
        const showCard = cardLayout || Boolean(item.shops);
        const shopLocation = [item.shops?.prefecture, item.shops?.city]
          .filter(Boolean)
          .join(" ");
        const authorInTopRow = authorInHeader && Boolean(item.comment.trim());
        const own = userId !== null && item.user_id === userId;
        const canEdit = onChanged && (admin || own);
        const publishing = own && item.is_private && !options.privatePost;
        const dateLabel = (
          <time dateTime={item.commented_on}>
            {item.commented_on.replaceAll("-", ".")}
          </time>
        );
        const date = canEdit ? (
          <>
            {dateLabel}
            <button
              type="button"
              className="ledger-date-button"
              aria-label={`${item.commented_on}の記帳日を編集`}
              title="記帳日を編集"
              disabled={busy}
              onClick={() => {
                setEditing(null);
                setEditingDate(item.id);
              }}
            >
              <CalendarDays size={15} aria-hidden="true" />
            </button>
            {editingDate === item.id && (
              <LedgerDateEditor
                key={item.id}
                initialDate={item.commented_on}
                busy={busy}
                onSave={(value) => void updateDate(item, value)}
                onCancel={() => setEditingDate(null)}
              />
            )}
          </>
        ) : (
          dateLabel
        );
        const renderAuthor = (action?: string | null) => (
          <div
            className={`footprint-author${action ? " footprint-author-visit" : ""}`}
          >
            <UserAvatar profile={anonymous ? null : item.users} />
            <span>
              {authorName}
              {action && (
                <span className="footprint-visit-message">
                  {` さんが${action}`}
                </span>
              )}
            </span>
          </div>
        );
        const author = renderAuthor(automaticAction);
        const brandTags = brands.length ? (
          <ul
            className="visit-brand-tags"
            data-brand-icons={showBrandIcons || undefined}
          >
            {brands.map((brand) => (
              <li key={brand.id}>
                <BrandTag
                  brand={brand}
                  href={
                    personalLedger && brand.is_active === false
                      ? undefined
                      : personalLedger
                        ? masterDetailHref("brand", brand.id, "/my-ledger")
                        : masterDetailPath("brand", brand.id)
                  }
                  art={
                    showBrandIcons ? (
                      <BrandCardArt brewery={brand.breweries} />
                    ) : undefined
                  }
                />
              </li>
            ))}
          </ul>
        ) : null;
        const body =
          canEdit && editing === item.id ? (
            <form
              className="comment-edit"
              onSubmit={(event) => {
                event.preventDefault();
                void updateComment(item);
              }}
            >
              <textarea
                aria-label="コメントを編集"
                value={editText}
                onChange={(event) => setEditText(event.target.value)}
                maxLength={SHOP_COMMENT_MAX_LENGTH}
                required={!options.visited && brandCount === 0}
                disabled={busy}
              />
              {own && (
                <>
                  <LedgerOptions
                    value={options}
                    onChange={setOptions}
                    disabled={busy}
                  />
                  {!item.is_private &&
                    options.privatePost &&
                    brandCount > 0 && (
                      <small className="muted">
                        過去の取扱履歴は残ります。
                      </small>
                    )}
                </>
              )}
              {editText.trim().length > SHOP_COMMENT_MAX_LENGTH && (
                <small className="muted">
                  {SHOP_COMMENT_MAX_LENGTH}文字以内にしてください。
                </small>
              )}
              <div className="actions">
                <button
                  className="button small"
                  type="submit"
                  disabled={
                    busy ||
                    editText.trim().length > SHOP_COMMENT_MAX_LENGTH ||
                    !hasShopPostContent(options.visited, brandCount, editText)
                  }
                >
                  {publishing ? "公開する" : "保存"}
                </button>
                <button type="button" onClick={() => setEditing(null)}>
                  キャンセル
                </button>
              </div>
            </form>
          ) : item.comment.trim() ? (
            <p>
              <CommentText>{item.comment}</CommentText>
            </p>
          ) : null;
        const actions = canEdit && editing !== item.id && (
          <div className="comment-actions">
            <button
              type="button"
              aria-label="編集"
              title="編集"
              onClick={() => {
                setEditing(item.id);
                setEditingDate(null);
                setEditText(item.comment);
                setOptions({
                  visited: isVisited,
                  privatePost: Boolean(item.is_private),
                });
              }}
            >
              <Pencil size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="削除"
              title="削除"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    brandCount && !item.is_private
                      ? "この記帳を削除しますか？\n記帳に紐づく銘柄の確認記録も取り消します。過去の紐づきのない確認記録は残ります。\n取扱自体の誤りは「取扱銘柄の編集」で修正してください。"
                      : "この投稿を削除しますか？",
                  )
                )
                  void updateComment(item, true);
              }}
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>
        );
        const card = (
          <article
            className={`comment-item footprint-ledger${showCard ? " footprint-card" : automaticAction && !brandCount && editing !== item.id ? " footprint-ledger-compact" : ""}`}
            data-highlighted={item.id === highlightedPostId || undefined}
            key={item.id}
          >
            {showCard ? (
              <>
                <div className="footprint-card-header">
                  <div className="footprint-card-place">
                    {item.shops && !personalLedger ? (
                      <a
                        className="footprint-card-shop-art"
                        href={`/shops/${item.shop_id}`}
                        aria-label={item.shops.name}
                        tabIndex={-1}
                      >
                        <ShopCardArt shop={item.shops} interactive={false} />
                      </a>
                    ) : (
                      <span className="footprint-card-stamp" aria-hidden="true">
                        記
                      </span>
                    )}
                    <div className="footprint-card-identity">
                      <div className="footprint-card-date">{date}</div>
                      {item.shops && (
                        <>
                          <div className="footprint-card-shop">
                            {personalLedger && !item.shops.is_active ? (
                              <span>{item.shops.name}</span>
                            ) : (
                              <a href={`/shops/${item.shop_id}`}>
                                {item.shops.name}
                              </a>
                            )}
                            {personalLedger && isVisited && (
                              <FootprintIcon
                                className="shop-visited-icon"
                                size={19}
                                aria-label="訪問"
                              />
                            )}
                            {item.is_private && editing !== item.id && (
                              <span className="ledger-private-mark">
                                <LedgerPrivateIcon />
                                内緒
                              </span>
                            )}
                          </div>
                          {shopLocation && (
                            <div className="footprint-card-location">
                              {shopLocation}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  {actions}
                  {brandTags && (
                    <div className="footprint-card-brands">{brandTags}</div>
                  )}
                </div>
                {(!personalLedger || body) && (
                  <div
                    className="footprint-card-footer"
                    data-has-comment={Boolean(body) || undefined}
                  >
                    {!personalLedger &&
                      (canEdit && editing === item.id
                        ? renderAuthor()
                        : author)}
                    {body}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="footprint-ledger-date">
                  {date}
                  {authorInTopRow && author}
                </div>
                {automaticAction && !authorInTopRow && author}
                {body}
                {brandTags}
                {!automaticAction && !authorInTopRow && author}
                {actions}
              </>
            )}
          </article>
        );
        const content = insertAfter?.[index + 1];
        if (!content) return card;
        return (
          <Fragment key={item.id}>
            {card}
            {content}
          </Fragment>
        );
      })}
      {!comments.length && <p className="muted">まだ記帳がありません。</p>}
    </div>
  );
}
