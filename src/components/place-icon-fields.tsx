"use client";

import { useState } from "react";
import type { PlaceIcon } from "@/lib/types";

export function PlaceIconFields({
  icon,
  label,
}: {
  icon?: PlaceIcon | null;
  label: string;
}) {
  const [source, setSource] = useState(
    icon?.use_image_url ? "url" : "instagram",
  );
  const [imageUrl, setImageUrl] = useState(icon?.image_url ?? "");

  return (
    <fieldset className="place-icon-settings">
      <legend>{label}</legend>
      <div className="place-icon-form">
        <label>
          設定方法
          <select
            name="place_icon_source"
            value={source}
            onChange={(event) => setSource(event.target.value)}
          >
            <option value="instagram">Instagramから設定</option>
            <option value="url">画像URLで指定</option>
          </select>
        </label>
        {source === "url" && (
          <label>
            画像URL
            <input
              name="place_icon_url"
              type="url"
              required
              maxLength={2048}
              placeholder="https://"
              value={imageUrl}
              onChange={(event) => setImageUrl(event.target.value)}
            />
          </label>
        )}
      </div>
    </fieldset>
  );
}
