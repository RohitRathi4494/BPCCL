"use client";

import { useActionState, useState } from "react";
import { CheckCircle2, Loader2, MessageCircle } from "lucide-react";
import {
  savePhotoRequestMessage,
  type PhotoMessageState,
} from "@/app/admin/(protected)/registrations/actions";

const DEFAULT_TEMPLATE =
  "Hi {{name}}, the photo on your registration isn't clear enough for your player profile. Please reply with a clear, front-facing, passport-style photo at your earliest. Thank you!";

/** First word of a full name, title-cased input assumed. Falls back to "there". */
function firstName(full: string): string {
  const first = full.trim().split(/\s+/)[0];
  return first || "there";
}

/** Replace the {{name}} placeholder (any spacing/casing) with the player's name. */
function resolveMessage(template: string, name: string): string {
  return template.replace(/\{\{\s*name\s*\}\}/gi, name);
}

/**
 * Admin "request a clear photo" nudge. The message wording is league-owner
 * editable (saved to league_settings) and `{{name}}` is substituted with the
 * player's first name. "Open WhatsApp" launches a click-to-chat link
 * (wa.me/<number>?text=…) pre-filled with the current message — the admin
 * reviews it and sends from their own WhatsApp.
 */
export function PhotoRequest({
  playerName,
  waPhone,
  initialMessage,
}: {
  playerName: string;
  /** Player phone normalised to WhatsApp format (e.g. 919876543210), or null. */
  waPhone: string | null;
  initialMessage: string | null;
}) {
  const [message, setMessage] = useState(initialMessage?.trim() || DEFAULT_TEMPLATE);
  const [state, formAction, pending] = useActionState<PhotoMessageState, FormData>(
    savePhotoRequestMessage,
    {},
  );

  const resolved = resolveMessage(message, firstName(playerName));
  const waHref = waPhone
    ? `https://wa.me/${waPhone}?text=${encodeURIComponent(resolved)}`
    : null;

  return (
    <div className="rounded-lg border border-border bg-card p-6">
      <div className="flex items-center gap-2">
        <MessageCircle className="size-4 text-primary" />
        <h2 className="font-heading text-lg font-bold tracking-tight text-foreground uppercase">
          Request a Clear Photo
        </h2>
      </div>
      <p className="mt-1 mb-4 text-xs text-muted-foreground">
        Opens WhatsApp with this message pre-filled — review it, then send. Edit
        the wording below and save it as the default for every player.
      </p>

      <form action={formAction} className="flex flex-col gap-3">
        <label
          htmlFor="photo_request_message"
          className="font-mono text-[10px] tracking-[0.16em] text-muted-foreground uppercase"
        >
          Message template · <span className="text-primary">{"{{name}}"}</span> ={" "}
          player&apos;s first name
        </label>
        <textarea
          id="photo_request_message"
          name="message"
          rows={5}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          maxLength={1000}
          className="w-full resize-y rounded-sm border border-input bg-background px-3 py-2 text-sm text-foreground outline-none transition-colors focus:border-primary focus:ring-1 focus:ring-primary"
        />

        <div className="flex flex-wrap items-center gap-2">
          {waHref ? (
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-fit items-center gap-2 rounded-sm bg-[#25D366] px-3.5 py-2 font-heading text-xs font-bold tracking-wide text-black uppercase transition-opacity hover:opacity-90"
            >
              <MessageCircle className="size-3.5" /> Open WhatsApp
            </a>
          ) : (
            <span className="inline-flex w-fit items-center rounded-sm border border-border px-3.5 py-2 font-heading text-xs font-bold tracking-wide text-muted-foreground uppercase opacity-60">
              No valid WhatsApp number
            </span>
          )}

          <button
            type="submit"
            disabled={pending}
            className="inline-flex w-fit items-center gap-2 rounded-sm border border-border px-3.5 py-2 font-heading text-xs font-bold tracking-wide text-foreground uppercase transition-colors hover:border-primary hover:text-primary disabled:opacity-60"
          >
            {pending && <Loader2 className="size-3.5 animate-spin" />}
            Save template
          </button>

          {state.saved && (
            <span className="inline-flex items-center gap-1 text-xs text-accent">
              <CheckCircle2 className="size-3.5" /> Saved
            </span>
          )}
          {state.error && (
            <span className="text-xs text-[var(--closed)]">{state.error}</span>
          )}
        </div>
      </form>
    </div>
  );
}
