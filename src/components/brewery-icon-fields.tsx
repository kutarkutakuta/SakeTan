"use client";

import { useState } from "react";
import type { Brewery } from "@/lib/types";

export function BreweryIconFields({ icon }: { icon: Brewery["icon"] }) {
  const [source, setSource] = useState(
    icon?.use_image_url ? "url" : "instagram",
  );
  const [imageUrl, setImageUrl] = useState(icon?.image_url ?? "");

  return (
    <fieldset className="brewery-icon-settings">
      <legend>酒蔵アイコン</legend>
      <div className="brewery-icon-form">
        <label>
          設定方法
          <select
            name="brewery_icon_source"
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
              name="brewery_icon_url"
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
