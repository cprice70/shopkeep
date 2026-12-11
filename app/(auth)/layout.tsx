import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Authentication | ShopKeep",
  description: "Sign in or create an account to manage your shop",
};

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center gap-6 bg-bg px-4 py-16 text-ink">
      <div className="font-display text-xl font-semibold tracking-tight">ShopKeep</div>
      <section className="sk-card w-full max-w-[400px]">
        <div className="p-6">{children}</div>
      </section>
    </div>
  );
}
