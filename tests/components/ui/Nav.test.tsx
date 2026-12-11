import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const pathname = vi.hoisted(() => ({ value: "/dashboard" }));
vi.mock("next/navigation", () => ({
  usePathname: () => pathname.value,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/lib/auth/client", () => ({ authClient: { signOut: vi.fn() } }));
import { Nav } from "@/components/ui";

afterEach(() => cleanup());

describe("Nav", () => {
  it("marks only Today current on /dashboard", () => {
    pathname.value = "/dashboard";
    render(<Nav email="owner@example.com" isOwner />);
    expect(screen.getByRole("link", { name: "Today" }).getAttribute("aria-current")).toBe("page");
    expect(screen.queryByRole("link", { name: "Dashboard" })).toBeNull();
    expect(screen.getByRole("link", { name: "Orders" }).getAttribute("aria-current")).toBeNull();
  });
  it("marks the section current on a nested page", () => {
    pathname.value = "/dashboard/orders/abc123";
    render(<Nav email="owner@example.com" isOwner />);
    expect(screen.getByRole("link", { name: "Orders" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Today" }).getAttribute("aria-current")).toBeNull();
  });
  it("does not mark a section current for a path that only shares its prefix", () => {
    pathname.value = "/dashboard/orders-archive";
    render(<Nav email="owner@example.com" isOwner />);
    expect(screen.getByRole("link", { name: "Orders" }).getAttribute("aria-current")).toBeNull();
  });
  it("hides Settings from non-owners", () => {
    render(<Nav email="packer@example.com" isOwner={false} />);
    expect(screen.queryByRole("link", { name: "Settings" })).toBeNull();
    expect(screen.getByText("packer@example.com")).toBeTruthy();
  });
  it("shows Account to staff and owners", () => {
    render(<Nav email="packer@example.com" isOwner={false} />);
    expect(screen.getByRole("link", { name: "Account" }).getAttribute("href")).toBe("/dashboard/account");
    cleanup();
    render(<Nav email="owner@example.com" isOwner />);
    expect(screen.getByRole("link", { name: "Account" })).toBeTruthy();
  });
  it("shows Settings to owners", () => {
    render(<Nav email="owner@example.com" isOwner />);
    expect(screen.getByRole("link", { name: "Settings" }).getAttribute("href")).toBe("/dashboard/settings");
  });
  it("Menu button opens the links and choosing one closes them", () => {
    render(<Nav email="owner@example.com" isOwner />);
    const menu = screen.getByRole("button", { name: "Menu" });
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(menu.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(menu);
    expect(menu.getAttribute("aria-expanded")).toBe("true");
    expect(nav.getAttribute("data-open")).toBe("true");
    fireEvent.click(screen.getByRole("link", { name: "Products" }));
    expect(nav.getAttribute("data-open")).toBe("false");
  });
});

describe("Nav email", () => {
  it("marks the email so a long one is trimmed instead of pushing the bar wide", () => {
    render(<Nav email="a-very-long-address@example.com" isOwner />);
    expect(screen.getByText("a-very-long-address@example.com").className).toContain("sk-nav__email");
  });
});
