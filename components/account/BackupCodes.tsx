"use client";

import toast from "react-hot-toast";
import { Button } from "@/components/ui";

/** Backup codes, shown once. They live only in the page's memory and are gone on reload. */
export default function BackupCodes({ codes, replaced = false }: { codes: string[]; replaced?: boolean }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      toast.success("Backup codes copied");
    } catch {
      toast.error("Couldn't copy. Select the codes and copy them yourself.");
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm">
        Save these somewhere safe. Each code works once. You won&apos;t see them again.
        {replaced ? " Your old codes no longer work." : ""}
      </p>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-1 rounded-md border border-border bg-surface-sunken p-3 font-mono text-sm">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <Button variant="secondary" size="sm" onClick={copy}>
        Copy codes
      </Button>
    </div>
  );
}
