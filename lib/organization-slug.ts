/** Better Auth organizations need a unique slug; ShopKeep never shows it, so a suffix keeps it unique. */
export function organizationSlug(name: string, suffix: string): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40)
      .replace(/-+$/g, "") || "shop";
  return `${base}-${suffix}`;
}
