"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import toast from "react-hot-toast";
import { authClient } from "@/lib/auth/client";

export default function SignOutButton({ className }: { className?: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function signOut() {
    setPending(true);
    try {
      const { error } = await authClient.signOut();
      if (error) {
        toast.error("Couldn't sign out. Please try again.");
        setPending(false);
        return;
      }
      router.push("/login");
      router.refresh();
    } catch {
      toast.error("Couldn't sign out. Please try again.");
      setPending(false);
    }
  }

  return (
    <button type="button" onClick={signOut} disabled={pending} className={className ?? "sk-btn sk-btn--secondary sk-btn--sm"}>
      {pending ? "Signing out..." : "Sign Out"}
    </button>
  );
}
