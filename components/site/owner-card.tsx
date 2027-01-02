"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

/**
 * Fixed-size owner card on a team page. Text that doesn't fit is cut off, and
 * "Read more" opens all of it in a floating box. The button only appears when
 * something is actually cut off at the current screen size.
 */
export function OwnerCard({
  name,
  designation,
  description,
  photo,
}: {
  name: string;
  designation: string | null;
  description: string | null;
  photo: React.ReactNode;
}) {
  const content = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [clipped, setClipped] = useState(false);

  useEffect(() => {
    const el = content.current;
    if (!el) return;
    // Fires once on observe, then whenever the card's width changes.
    const observer = new ResizeObserver(() => {
      setClipped(
        [...el.querySelectorAll("[data-clamp]")].some(
          (t) => t.scrollHeight > t.clientHeight + 1,
        ),
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [name, designation, description]);

  return (
    <li className="overflow-hidden rounded-2xl border border-[var(--team)]/40 bg-card">
      {photo}
      <div ref={content} className="h-60 p-5">
        <h3
          data-clamp
          className="line-clamp-2 font-heading text-xl font-bold break-words text-foreground uppercase"
        >
          {name}
        </h3>
        {designation && (
          <p data-clamp className="mt-1 line-clamp-1 text-sm font-medium break-all text-accent">
            {designation}
          </p>
        )}
        {description && (
          <p
            data-clamp
            className="mt-3 line-clamp-4 text-left text-sm leading-relaxed break-words whitespace-pre-line text-foreground/80"
          >
            {description}
          </p>
        )}
        {clipped && (
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={`Read more about ${name}`}
            onClick={() => dialog.current?.showModal()}
            className="mt-1 py-1 text-sm font-semibold text-accent hover:underline"
          >
            Read more
          </button>
        )}
      </div>

      {clipped && (
        <dialog
          ref={dialog}
          aria-label={name}
          // The dialog itself has no padding, so a click on it is on the backdrop.
          onClick={(e) => {
            if (e.target === e.currentTarget) e.currentTarget.close();
          }}
          className="m-auto w-[calc(100%-2.5rem)] max-w-xl rounded-2xl border border-[var(--team)]/50 bg-card text-left text-foreground shadow-2xl backdrop:bg-black/70"
        >
          <div className="flex max-h-[80dvh] flex-col">
            <div className="flex items-start justify-between gap-4 border-b border-border p-5">
              <div className="min-w-0">
                <h3 className="font-heading text-xl font-bold break-words uppercase">{name}</h3>
                {designation && (
                  <p className="mt-1 text-sm font-medium break-words text-accent">{designation}</p>
                )}
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => dialog.current?.close()}
                className="-m-2 grid size-10 shrink-0 place-items-center rounded-full text-foreground/70 transition-colors hover:text-foreground"
              >
                <X className="size-5" />
              </button>
            </div>
            {description && (
              <p className="overflow-y-auto overscroll-contain p-5 text-left text-base leading-relaxed break-words whitespace-pre-line text-foreground/85">
                {description}
              </p>
            )}
          </div>
        </dialog>
      )}
    </li>
  );
}
