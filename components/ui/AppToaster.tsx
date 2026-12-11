"use client";

import { Toaster } from "react-hot-toast";

// Inline, not a class: the library injects its own toast styles at runtime, and those outrank layered CSS.
const toastStyle = {
  background: "var(--ink)",
  color: "var(--bg)",
  padding: "var(--space-3) var(--space-4)",
  borderRadius: "var(--radius-md)",
  boxShadow: "var(--shadow-md)",
  fontWeight: 500,
  maxWidth: 420,
};

/** The app's single toast outlet. Mounted once in the root layout. */
export function AppToaster() {
  return <Toaster position="top-right" toastOptions={{ style: toastStyle }} />;
}
