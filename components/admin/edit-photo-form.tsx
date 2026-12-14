"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { Loader2, User, Upload } from "lucide-react";
import { PHOTO_MAX_BYTES, PHOTO_MIME_TYPES } from "@/lib/registration";
import { compressImage } from "@/lib/images/compress";
import { updatePlayerPhoto } from "@/app/admin/(protected)/registrations/actions";

/**
 * Admin control to change a registered player's photo from the review page.
 * Mirrors the public `PhotoUpload` flow — compress in the browser to a small
 * WebP/JPEG, then hand the blob to the `updatePlayerPhoto` server action, which
 * stores it and overwrites `players.photo_url`. The box shows the new image as
 * soon as the save returns, without a full page reload.
 */
export function EditPhotoForm({
  playerId,
  photoUrl,
  name,
}: {
  playerId: string;
  photoUrl: string | null;
  name: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [current, setCurrent] = useState<string | null>(photoUrl);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File) {
    setError(null);
    if (!PHOTO_MIME_TYPES.includes(file.type)) {
      setError("Use a JPG, PNG or WebP image.");
      return;
    }
    if (file.size > PHOTO_MAX_BYTES) {
      setError("Image must be under 5 MB.");
      return;
    }

    const localPreview = URL.createObjectURL(file);
    setPreview(localPreview);
    setBusy(true);
    try {
      const { blob, type } = await compressImage(file);
      const ext = type === "image/webp" ? "webp" : "jpg";
      const fd = new FormData();
      fd.append("player_id", playerId);
      fd.append("file", blob, `photo.${ext}`);

      const res = await updatePlayerPhoto(fd);
      setBusy(false);
      if (res.error || !res.url) {
        console.error("admin photo update:", res.error);
        setError(res.error ?? "Upload failed — please try again.");
        setPreview(null);
        return;
      }
      setCurrent(res.url);
      setPreview(null);
    } catch (e) {
      console.error("admin photo update:", e);
      setBusy(false);
      setError("Couldn't process that image — please try another.");
      setPreview(null);
    } finally {
      URL.revokeObjectURL(localPreview);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const shown = preview ?? current;

  return (
    <div className="flex shrink-0 flex-col items-center gap-2">
      <div className="relative grid size-24 place-items-center overflow-hidden rounded-md border border-border bg-background">
        {shown ? (
          preview ? (
            // Local object-URL preview during upload — plain img (not next/image).
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shown} alt={name} className="size-full object-cover" />
          ) : (
            <Image
              src={shown}
              alt={name}
              fill
              sizes="96px"
              className="object-cover"
            />
          )
        ) : (
          <User className="size-8 text-muted-foreground/50" />
        )}
        {busy && (
          <div className="absolute inset-0 grid place-items-center bg-background/70">
            <Loader2 className="size-5 animate-spin text-primary" />
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={busy}
        className="inline-flex items-center gap-1.5 rounded-sm border border-input bg-background px-2.5 py-1 font-mono text-[10px] tracking-wider text-foreground uppercase transition-colors hover:border-primary disabled:opacity-60"
      >
        <Upload className="size-3" />
        {current ? "Change photo" : "Add photo"}
      </button>

      <input
        ref={inputRef}
        type="file"
        accept={PHOTO_MIME_TYPES.join(",")}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleFile(f);
        }}
      />

      {error && (
        <p className="max-w-[9rem] text-center text-[11px] text-[var(--closed)]">
          {error}
        </p>
      )}
    </div>
  );
}
