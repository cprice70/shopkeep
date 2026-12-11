"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useState } from "react";
import SignOutButton from "@/components/SignOutButton";

const LINKS = [
  { href: "/dashboard", label: "Today", ownerOnly: false },
  { href: "/dashboard/products", label: "Products", ownerOnly: false },
  { href: "/dashboard/orders", label: "Orders", ownerOnly: false },
  { href: "/dashboard/inventory", label: "Inventory", ownerOnly: false },
  { href: "/dashboard/account", label: "Account", ownerOnly: false },
  { href: "/dashboard/settings", label: "Settings", ownerOnly: true },
];

/** Today is current only on its own page; other links also cover their nested pages. */
function isCurrent(pathname: string, href: string) {
  if (href === "/dashboard") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function Nav({ email, isOwner }: { email: string; isOwner: boolean }) {
  const pathname = usePathname() ?? "";
  const [open, setOpen] = useState(false);
  const linksId = useId();

  return (
    <nav className="sk-nav" aria-label="Main" data-open={open}>
      <Link className="sk-nav__brand" href="/dashboard" onClick={() => setOpen(false)}>
        ShopKeep
      </Link>
      <button
        type="button"
        className="sk-btn sk-btn--secondary sk-btn--sm sk-nav__menu"
        aria-expanded={open}
        aria-controls={linksId}
        onClick={() => setOpen((value) => !value)}
      >
        Menu
      </button>
      <div className="sk-nav__links" id={linksId}>
        {LINKS.filter((link) => isOwner || !link.ownerOnly).map((link) => (
          <Link
            key={link.href}
            className="sk-nav__link"
            href={link.href}
            aria-current={isCurrent(pathname, link.href) ? "page" : undefined}
            onClick={() => setOpen(false)}
          >
            {link.label}
          </Link>
        ))}
      </div>
      <div className="sk-nav__user">
        <span className="sk-nav__email" title={email}>
          {email}
        </span>
        <SignOutButton />
      </div>
    </nav>
  );
}
