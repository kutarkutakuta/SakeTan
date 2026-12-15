"use client";

import Image from "next/image";
import { useId, useRef, useState, type ReactNode } from "react";
import { instagramUsername } from "@/lib/instagram-brand-review";
import { instagramProfileImageUrl } from "@/lib/shop-instagram-profile";
import type { Brewery } from "@/lib/types";

export function InstagramProfileArt({
  account,
  fallback,
  eager = false,
  interactive = false,
}: {
  account?: Pick<
    Brewery,
    "name" | "social_urls" | "is_active" | "instagram_profile" | "icon"
  > | null;
  fallback: ReactNode;
  eager?: boolean;
  interactive?: boolean;
}) {
  const profile =
    account?.is_active !== false
      ? account?.social_urls?.map(instagramUsername).find(Boolean)
      : null;
  const image =
    profile && account?.instagram_profile?.username === profile
      ? instagramProfileImageUrl(account.instagram_profile.image_url)
      : null;
  if (account?.is_active !== false && account?.icon?.use_image_url) {
    const url = account.icon.image_url;
    return (
      <BreweryUrlArt key={url} image={url} eager={eager} fallback={fallback} />
    );
  }
  if (!image || !account) return fallback;
  return (
    <ProfileImage
      key={image}
      image={image}
      name={account.name}
      eager={eager}
      interactive={interactive}
      fallback={fallback}
    />
  );
}

function BreweryUrlArt({
  image,
  eager,
  fallback,
}: {
  image: string;
  eager: boolean;
  fallback: ReactNode;
}) {
  const [loaded, setLoaded] = useState(false);
  return (
    <span
      className="brand-card-art place-card-art instagram-profile-art brewery-url-art"
      data-loaded={loaded}
    >
      {fallback}
      <span className="instagram-profile-thumbnail">
        <Image
          unoptimized
          src={image}
          width={36}
          height={36}
          alt=""
          loading={eager ? "eager" : "lazy"}
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => setLoaded(false)}
        />
      </span>
    </span>
  );
}

function ProfileImage({
  image,
  name,
  eager,
  interactive,
  fallback,
}: {
  image: string;
  name: string;
  eager: boolean;
  interactive: boolean;
  fallback: ReactNode;
}) {
  const [loaded, setLoaded] = useState(false);
  const previewId = useId();
  const anchorName = `--instagram-profile-${previewId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const previewRef = useRef<HTMLSpanElement>(null);
  const pinned = useRef(false);
  const description = `${name}のInstagramプロフィール画像`;
  const thumbnail = (
    <Image
      unoptimized
      src={image}
      alt=""
      width={36}
      height={36}
      loading={eager ? "eager" : "lazy"}
      referrerPolicy="no-referrer"
      onLoad={() => setLoaded(true)}
      onError={() => setLoaded(false)}
    />
  );

  return (
    <span
      className="brand-card-art place-card-art instagram-profile-art"
      data-loaded={loaded}
      onPointerEnter={(event) => {
        if (
          interactive &&
          loaded &&
          event.pointerType === "mouse" &&
          CSS.supports("position-area", "block-end")
        ) {
          previewRef.current?.showPopover();
        }
      }}
      onPointerLeave={() => {
        if (!pinned.current) previewRef.current?.hidePopover();
      }}
    >
      {fallback}
      {interactive ? (
        <button
          type="button"
          className="instagram-profile-thumbnail"
          aria-label={`${description}を拡大`}
          popoverTarget={previewId}
          style={{ anchorName }}
          onClick={(event) => {
            const open = previewRef.current?.matches(":popover-open");
            if (open && !pinned.current) {
              pinned.current = true;
              event.preventDefault();
            } else {
              pinned.current = !open;
            }
          }}
        >
          {thumbnail}
        </button>
      ) : (
        <span className="instagram-profile-thumbnail">{thumbnail}</span>
      )}
      {interactive && loaded && (
        <span
          ref={previewRef}
          id={previewId}
          className="instagram-profile-preview"
          popover="auto"
          style={{ positionAnchor: anchorName }}
          onToggle={(event) => {
            if (event.newState === "closed") pinned.current = false;
          }}
        >
          <Image
            unoptimized
            src={image}
            alt={description}
            width={176}
            height={176}
            loading="lazy"
            referrerPolicy="no-referrer"
          />
        </span>
      )}
    </span>
  );
}
