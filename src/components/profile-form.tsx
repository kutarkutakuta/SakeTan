"use client";

import { useId, useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { UserAvatar, type AvatarProfile } from "./user-avatar";
import { mutate } from "@/lib/client";
import { useToast } from "@/components/toast-provider";

export function ProfileForm({
  initialName,
  initialAvatar,
}: {
  initialName: string;
  initialAvatar: AvatarProfile | null;
}) {
  const { showToast } = useToast();
  const nameId = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);
  const [avatar, setAvatar] = useState<AvatarProfile>(initialAvatar ?? {});
  const [avatarBusy, setAvatarBusy] = useState(false);
  const mode = avatar.avatar_mode ?? "provider";
  async function saveAvatar(
    mode: "provider" | "default" | "custom",
    image: string | null = null,
  ) {
    setAvatarBusy(true);
    try {
      await mutate({ kind: "avatar", mode, image });
      setAvatar((a) => ({
        ...a,
        avatar_mode: mode,
        custom_avatar:
          mode === "custom" && image !== null ? image : a.custom_avatar,
      }));
      window.dispatchEvent(new Event("saketan:profile-changed"));
      showToast("プロフィール画像を変更しました");
    } catch (e) {
      showToast(
        e instanceof Error ? e.message : "画像を変更できませんでした",
        "error",
      );
    } finally {
      setAvatarBusy(false);
    }
  }
  async function upload(file: File) {
    setAvatarBusy(true);
    try {
      if (
        !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
        file.size > 10000000
      )
        throw new Error("10MB以下のJPEG・PNG・WebP画像を選択してください");
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 128;
      const side = Math.min(bitmap.width, bitmap.height);
      canvas
        .getContext("2d")!
        .drawImage(
          bitmap,
          (bitmap.width - side) / 2,
          (bitmap.height - side) / 2,
          side,
          side,
          0,
          0,
          128,
          128,
        );
      bitmap.close();
      await saveAvatar("custom", canvas.toDataURL("image/webp", 0.85));
    } catch (e) {
      showToast(
        e instanceof Error ? e.message : "画像を読み込めませんでした",
        "error",
      );
    } finally {
      setAvatarBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    try {
      await mutate({ kind: "profile", name });
      setName(name.trim());
      showToast("表示名を変更しました");
      window.dispatchEvent(new Event("saketan:profile-changed"));
    } catch (reason) {
      showToast(
        reason instanceof Error
          ? reason.message
          : "表示名を変更できませんでした",
        "error",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="card profile-form"
      aria-label="プロフィール"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="profile-avatar-panel">
        <UserAvatar profile={avatar} />
        <div className="profile-avatar-details">
          <h2>プロフィール画像</h2>
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void upload(file);
            }}
          />
          <div className="profile-avatar-actions" aria-busy={avatarBusy}>
            <button
              type="button"
              className="button ghost small"
              disabled={avatarBusy}
              onClick={() => fileInput.current?.click()}
            >
              <ImagePlus size={17} aria-hidden="true" />
              {avatarBusy
                ? "変更中…"
                : avatar.custom_avatar
                  ? "画像を変更"
                  : "画像を選ぶ"}
            </button>
            {avatar.custom_avatar && (
              <button
                type="button"
                className="button ghost small"
                aria-pressed={mode === "custom"}
                disabled={avatarBusy}
                onClick={() => void saveAvatar("custom")}
              >
                登録画像
              </button>
            )}
            <button
              type="button"
              className="button ghost small"
              aria-pressed={mode === "default"}
              disabled={avatarBusy}
              onClick={() => void saveAvatar("default")}
            >
              デフォルトアイコン
            </button>
            <button
              type="button"
              className="button ghost small"
              aria-pressed={mode === "provider"}
              disabled={avatarBusy}
              onClick={() => void saveAvatar("provider")}
            >
              ログイン時の画像
            </button>
          </div>
        </div>
      </div>
      <div className="profile-name-panel">
        <label htmlFor={nameId}>表示名</label>
        <div className="profile-name-actions">
          <input
            id={nameId}
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            maxLength={30}
            autoComplete="nickname"
          />
          <button
            className="button"
            type="submit"
            disabled={busy || !name.trim()}
          >
            {busy ? "保存中…" : "保存"}
          </button>
        </div>
      </div>
    </form>
  );
}
