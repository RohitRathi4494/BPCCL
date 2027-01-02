"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, ExternalLink, Loader2, Plus, Trash2, Upload, User } from "lucide-react";
import {
  deleteOwner,
  moveOwner,
  saveFranchisePage,
  saveOwner,
  type FranchiseState,
} from "@/app/admin/(protected)/franchises/actions";
import type { FranchiseRow, OwnerRow } from "@/app/admin/(protected)/franchises/page";
import { StateMsg, fieldClass, labelClass } from "@/components/admin/franchise-manager";
import { franchiseSlug } from "@/lib/franchises";
import { compressImage } from "@/lib/images/compress";
import { PHOTO_MIME_TYPES } from "@/lib/registration";

const buttonClass =
  "inline-flex items-center gap-2 rounded-sm border border-border px-4 py-2 font-heading text-xs font-bold tracking-wide text-foreground uppercase transition-colors hover:border-primary hover:text-primary disabled:opacity-60";
const iconButtonClass =
  "grid size-8 place-items-center rounded-sm border border-border text-muted-foreground transition-colors hover:border-primary hover:text-primary disabled:opacity-40";

/** Admin editor for a team's public page: its description and its owners. */
export function FranchisePageEditor({ f }: { f: FranchiseRow }) {
  const [state, save, saving] = useActionState<FranchiseState, FormData>(
    saveFranchisePage,
    {},
  );
  // Controlled, so React's post-submit form reset can't discard typed text.
  const [description, setDescription] = useState(f.description ?? "");
  const [adding, setAdding] = useState(false);

  return (
    <div className="flex flex-col gap-4">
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
          <textarea
            name="description"
            rows={4}
            maxLength={1000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className={fieldClass}
          />
        </label>
        <div className="flex items-center gap-3">
          <button type="submit" disabled={saving} className={buttonClass}>
            {saving && <Loader2 className="size-3.5 animate-spin" />}
            Save description
          </button>
          <StateMsg state={state} />
        </div>
      </form>

      <div className="flex flex-col gap-3">
        <span className={labelClass}>Owners on the website</span>
        {f.owners.length === 0 && (
          <p className="text-xs text-muted-foreground">
            {f.setupOwners.length > 0
              ? `The page currently shows the owners from Auction Setup (${f.setupOwners.join(", ")}). Once you add an owner here, only the owners you add are shown.`
              : "No owners yet."}
          </p>
        )}
        {f.owners.map((o, i) => (
          <OwnerForm
            key={o.id}
            franchiseId={f.id}
            owner={o}
            first={i === 0}
            last={i === f.owners.length - 1}
          />
        ))}
        {adding ? (
          <OwnerForm franchiseId={f.id} owner={null} onClose={() => setAdding(false)} />
        ) : (
          <button type="button" onClick={() => setAdding(true)} className={`${buttonClass} self-start`}>
            <Plus className="size-3.5" /> Add owner
          </button>
        )}
      </div>
    </div>
  );
}

/** One owner. `owner` null = a new one, which closes itself once saved. */
function OwnerForm({
  franchiseId,
  owner,
  first,
  last,
  onClose,
}: {
  franchiseId: string;
  owner: OwnerRow | null;
  first?: boolean;
  last?: boolean;
  onClose?: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(owner?.name ?? "");
  const [designation, setDesignation] = useState(owner?.designation ?? "");
  const [description, setDescription] = useState(owner?.description ?? "");
  // A picked photo waits here until Save. `null` = photo removed.
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null | undefined>();
  const [confirming, setConfirming] = useState(false);
  const [state, setState] = useState<FranchiseState>({});
  const [busy, run] = useTransition();

  const shown = photo === undefined ? (owner?.photo_url ?? null) : (photo?.url ?? null);
  const who = name.trim() || "new owner";

  async function pick(file: File) {
    setState({});
    if (!PHOTO_MIME_TYPES.includes(file.type)) {
      setState({ error: "Use a JPG, PNG or WebP image." });
      return;
    }
    try {
      const { blob } = await compressImage(file, { maxEdge: 1000, targetBytes: 250_000 });
      setPhoto({ blob, url: URL.createObjectURL(blob) });
    } catch (e) {
      console.error("owner photo:", e);
      setState({ error: "Couldn't read that image. Please try another." });
    }
  }

  function submit(action: (fd: FormData) => Promise<FranchiseState>, extra: Record<string, string> = {}) {
    const fd = new FormData();
    fd.append("franchise_id", franchiseId);
    if (owner) fd.append("owner_id", owner.id);
    for (const [k, v] of Object.entries(extra)) fd.append(k, v);
    if (action === saveOwner) {
      fd.append("name", name);
      fd.append("designation", designation);
      fd.append("description", description);
      if (photo) fd.append("file", photo.blob, "owner");
      if (photo === null) fd.append("remove_photo", "1");
    }
    setState({});
    run(async () => {
      try {
        const res = await action(fd);
        // The action revalidates this page, so the saved photo arrives via props.
        if (res.ok && action === saveOwner) setPhoto(undefined);
        if (res.ok && !owner) onClose?.();
        else setState(action === moveOwner && res.ok ? {} : res);
      } catch (e) {
        console.error("owner save:", e);
        setState({ error: "Could not save. Please check your connection and try again." });
      }
    });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(saveOwner);
      }}
      className="flex flex-col gap-3 rounded-md border border-border p-3"
    >
      <div className="flex gap-3">
        <div className="flex w-20 shrink-0 flex-col items-center gap-1">
          <div className="grid h-24 w-20 place-items-center overflow-hidden rounded-md border border-border bg-background">
            {shown ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={shown} alt={who} className="size-full object-cover object-top" />
            ) : (
              <User className="size-7 text-muted-foreground/50" />
            )}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
            aria-label={`${shown ? "Change" : "Add"} photo of ${who}`}
            className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline disabled:opacity-60"
          >
            <Upload className="size-3" /> {shown ? "Change" : "Add photo"}
          </button>
          {shown && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setPhoto(null)}
              aria-label={`Remove photo of ${who}`}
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
              e.target.value = "";
              if (file) void pick(file);
            }}
          />
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Name</span>
            <input
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className={fieldClass}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Designation (optional)</span>
            <input
              maxLength={100}
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              className={fieldClass}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className={labelClass}>Description</span>
            <textarea
              rows={4}
              maxLength={1000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={fieldClass}
            />
          </label>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={busy} className={buttonClass}>
          {busy && <Loader2 className="size-3.5 animate-spin" />}
          Save owner
        </button>
        {owner ? (
          <>
            <button
              type="button"
              disabled={busy || first}
              onClick={() => submit(moveOwner, { direction: "up" })}
              aria-label={`Move ${who} up`}
              className={iconButtonClass}
            >
              <ArrowUp className="size-4" />
            </button>
            <button
              type="button"
              disabled={busy || last}
              onClick={() => submit(moveOwner, { direction: "down" })}
              aria-label={`Move ${who} down`}
              className={iconButtonClass}
            >
              <ArrowDown className="size-4" />
            </button>
            {confirming ? (
              <span className="inline-flex items-center gap-3 text-xs">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => submit(deleteOwner)}
                  className="font-semibold text-[var(--closed)] hover:underline"
                >
                  Delete {who}?
                </button>
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className="text-muted-foreground hover:underline"
                >
                  Keep
                </button>
              </span>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirming(true)}
                aria-label={`Delete ${who}`}
                className={iconButtonClass}
              >
                <Trash2 className="size-4" />
              </button>
            )}
          </>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-2 text-xs text-muted-foreground hover:underline"
          >
            Cancel
          </button>
        )}
        {photo !== undefined && !busy && (
          <span className="text-xs text-muted-foreground">Photo changes when you save.</span>
        )}
        <StateMsg state={state} />
      </div>
    </form>
  );
}
