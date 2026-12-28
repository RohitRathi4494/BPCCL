"use client";

import { useActionState, useRef, useState } from "react";
import { ExternalLink, Loader2, Upload, User } from "lucide-react";
import {
  saveFranchisePage,
  setOwnerPhoto,
  type FranchiseState,
} from "@/app/admin/(protected)/franchises/actions";
import type { FranchiseRow } from "@/app/admin/(protected)/franchises/page";
import { StateMsg, fieldClass, labelClass } from "@/components/admin/franchise-manager";
import { franchiseSlug } from "@/lib/franchises";
import { compressImage } from "@/lib/images/compress";
import { PHOTO_MIME_TYPES } from "@/lib/registration";
import type { PublicOwner } from "@/lib/queries/franchises";

/** Admin editor for a team's public page. Photos save at once; text on submit. */
export function FranchisePageEditor({ f }: { f: FranchiseRow }) {
  const [state, save, saving] = useActionState<FranchiseState, FormData>(
    saveFranchisePage,
    {},
  );
  return (
    <form action={save} className="flex flex-col gap-3">
      <input type="hidden" name="franchise_id" value={f.id} />
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono text-[11px] tracking-wider text-muted-foreground uppercase">
          Public page
        </span>
        <a
          href={`/franchises/${franchiseSlug(f.name)}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
        >
          View page <ExternalLink className="size-3" />
        </a>
      </div>

      <label className="flex flex-col gap-1">
        <span className={labelClass}>Team description</span>
        <TextArea name="description" initial={f.description} rows={4} max={1000} />
      </label>

      <span className={labelClass}>Owners</span>
      {f.owners.length === 0 && (
        <p className="text-xs text-muted-foreground">
          No owners yet. Add them in Auction Setup and they will appear here.
        </p>
      )}
      {f.owners.map((o) => (
        <div key={o.key} className="flex gap-3">
          <OwnerPhoto franchiseId={f.id} owner={o} />
          <label className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="truncate text-sm font-medium text-foreground">{o.name}</span>
            <TextArea
              name={`bio:${o.key}`}
              initial={o.bio}
              rows={2}
              max={300}
              placeholder="Short description (optional)"
            />
          </label>
        </div>
      ))}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-sm border border-border px-4 py-2 font-heading text-xs font-bold tracking-wide text-foreground uppercase transition-colors hover:border-primary hover:text-primary disabled:opacity-60"
        >
          {saving && <Loader2 className="size-3.5 animate-spin" />}
          Save page text
        </button>
        <StateMsg state={state} />
      </div>
    </form>
  );
}

/** Controlled, so React's post-submit form reset can't discard typed text. */
function TextArea({
  initial,
  max,
  ...props
}: {
  initial: string | null;
  max: number;
  name: string;
  rows: number;
  placeholder?: string;
}) {
  const [value, setValue] = useState(initial ?? "");
  return (
    <textarea
      {...props}
      value={value}
      maxLength={max}
      onChange={(e) => setValue(e.target.value)}
      className={fieldClass}
    />
  );
}

function OwnerPhoto({ franchiseId, owner }: { franchiseId: string; owner: PublicOwner }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(file: File | null) {
    setError(null);
    if (file && !PHOTO_MIME_TYPES.includes(file.type)) {
      setError("Use a JPG, PNG or WebP image.");
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("franchise_id", franchiseId);
      fd.append("owner", owner.key);
      if (file) {
        const { blob } = await compressImage(file, { maxEdge: 900, targetBytes: 200_000 });
        fd.append("file", blob, "owner");
      }
      // The action revalidates this page, so the new photo arrives via props.
      const res = await setOwnerPhoto(fd);
      if (res.error) setError(res.error);
    } catch (e) {
      console.error("owner photo:", e);
      setError("Couldn't save that image. Please try another.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="flex w-20 shrink-0 flex-col items-center gap-1">
      <div className="relative grid h-24 w-20 place-items-center overflow-hidden rounded-md border border-border bg-background">
        {owner.photo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={owner.photo} alt={owner.name} className="size-full object-cover object-top" />
        ) : (
          <User className="size-7 text-muted-foreground/50" />
        )}
        {busy && (
          <div className="absolute inset-0 grid place-items-center bg-background/70">
            <Loader2 className="size-5 animate-spin text-primary" />
          </div>
        )}
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        aria-label={`${owner.photo ? "Change" : "Add"} photo of ${owner.name}`}
        className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline disabled:opacity-60"
      >
        <Upload className="size-3" /> {owner.photo ? "Change" : "Add photo"}
      </button>
      {owner.customPhoto && (
        <button
          type="button"
          disabled={busy}
          onClick={() => send(null)}
          aria-label={`Remove page photo of ${owner.name}`}
          className="text-[11px] text-muted-foreground hover:underline disabled:opacity-60"
        >
          Remove
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept={PHOTO_MIME_TYPES.join(",")}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void send(file);
        }}
      />
      {error && <p className="text-center text-[11px] text-[var(--closed)]">{error}</p>}
    </div>
  );
}
