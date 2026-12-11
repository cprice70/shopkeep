"use client";

import { useEffect, useId, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Button } from "./Button";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  /** Styles the confirm button as a destructive action. */
  destructive?: boolean;
  /** Disables both buttons while the confirmed action runs. */
  busy?: boolean;
  /** May return a promise; the dialog then ignores further confirms until it settles. */
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const titleId = useId();
  const bodyId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  // Blocks a second confirm between the first click and the caller marking the dialog busy.
  const confirmedRef = useRef(false);

  const wasBusyRef = useRef(busy);

  useEffect(() => {
    if (!busy) confirmedRef.current = false;
    // Disabling the focused button drops focus out of the dialog; bring it back when the action ends.
    if (open && wasBusyRef.current && !busy) cancelRef.current?.focus();
    wasBusyRef.current = busy;
  }, [open, busy]);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cancelRef.current?.focus();
    return () => previouslyFocused?.focus();
  }, [open]);

  if (!open) return null;

  function confirm() {
    if (busy || confirmedRef.current) return;
    confirmedRef.current = true;
    const result = onConfirm();
    if (result && typeof result.then === "function") {
      const release = () => {
        confirmedRef.current = false;
      };
      result.then(release, release);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.stopPropagation();
      if (!busy) onCancel();
      return;
    }
    if (event.key === "Tab") {
      // Two controls only: Tab and Shift+Tab both move to the other one.
      event.preventDefault();
      const next = document.activeElement === cancelRef.current ? confirmRef.current : cancelRef.current;
      next?.focus();
    }
  }

  function onBackdropClick(event: MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget && !busy) onCancel();
  }

  return (
    <div className="sk-backdrop" style={{ position: "fixed", inset: 0, zIndex: 50 }} onClick={onBackdropClick}>
      <div
        className="sk-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        tabIndex={-1}
        style={{ outline: "none" }}
        onKeyDown={onKeyDown}
      >
        <h2 className="sk-dialog__title" id={titleId}>
          {title}
        </h2>
        <div className="sk-dialog__body" id={bodyId}>
          {body}
        </div>
        <div className="sk-dialog__actions">
          <Button ref={cancelRef} variant="secondary" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button ref={confirmRef} variant={destructive ? "danger" : "primary"} disabled={busy} onClick={confirm}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
