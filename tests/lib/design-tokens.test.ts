import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
};
const css = read("app/globals.css");
const ui = read("app/ui.css");
const COLOR_TOKENS = ["bg","surface","surface-sunken","neutral-soft","border","border-strong","ink","ink-muted","accent","accent-hover","on-accent","accent-soft","success","success-soft","warning","warning-soft","danger","on-danger","danger-soft","rule","mark","on-mark","danger-fill","bar","bar-ink","bar-on"];

function block(source: string, startMarker: string) {
  const start = source.indexOf(startMarker);
  expect(start).toBeGreaterThan(-1);
  return source.slice(start, source.indexOf("}", start));
}

function token(blockText: string, name: string): string {
  const m = blockText.match(new RegExp(`(?<![\\w-])--${name}:\\s*(#[0-9a-fA-F]{6})`));
  expect(m, `--${name} hex value`).not.toBeNull();
  return m![1];
}
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const PAIRS: [string, string][] = [
  ["ink", "bg"], ["ink-muted", "bg"], ["ink", "surface"], ["ink-muted", "surface"],
  ["on-accent", "accent"], ["accent", "bg"], ["on-danger", "danger-fill"],
  ["danger", "bg"], ["danger", "danger-soft"], ["on-mark", "mark"],
  ["bar-on", "bar"], ["bar-ink", "bar"], ["success", "success-soft"], ["warning", "warning-soft"],
];

describe("design tokens", () => {
  it("defines every color token for light and dark", () => {
    const light = block(css, ":root {");
    const dark = css.slice(css.indexOf("prefers-color-scheme: dark"));
    for (const token of COLOR_TOKENS) {
      expect(light).toContain(`--${token}:`);
      expect(dark).toContain(`--${token}:`);
      expect(css).toContain(`--color-${token}: var(--${token})`);
    }
  });
  it("uses the Bench values", () => {
    const light = block(css, ":root {");
    const dark = css.slice(css.indexOf("prefers-color-scheme: dark"));
    expect(dark).toContain("--bg: #1e1f21");
    expect(dark).toContain("--bar: #141516");
    expect(dark).toContain("--mark: #f5b83d");
    expect(light).toContain("--bg: #f4f6f3");
    expect(light).toContain("--bar: #1d5a48");
    expect(light).toContain("--mark: #ffdd55");
  });
  it.each(["light", "dark"])("meets AA contrast for text pairs in %s mode", (mode) => {
    const source = mode === "light" ? block(css, ":root {") : css.slice(css.indexOf("prefers-color-scheme: dark"));
    for (const [fg, bg] of PAIRS) {
      expect(ratio(token(source, fg), token(source, bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("loads the Bench fonts and no others", () => {
    const layout = read("app/layout.tsx");
    for (const font of ["Bricolage_Grotesque", "Barlow", "Barlow_Condensed", "JetBrains_Mono"]) expect(layout).toContain(font);
    expect(layout).not.toContain("Geist");
    expect(css).not.toMatch(/geist|Arial/i);
    expect(css).toMatch(/@layer base\s*\{\s*h1,\s*h2,\s*h3\s*\{[^}]*font-family: var\(--font-display\)/);
    for (const name of ["--font-sans", "--font-display", "--font-condensed", "--font-mono"]) expect(css).toContain(`${name}:`);
  });
  it("ships the component classes inside the components layer", () => {
    expect(ui).toContain("@layer components");
    for (const cls of [".sk-btn--primary", ".sk-table tr.is-short", ".sk-badge--print", ".sk-dialog", ".sk-nav__link[aria-current=\"page\"]"]) {
      expect(ui).toContain(cls);
    }
  });
});

describe("review fixes", () => {
  it("follows the system's dark setting through the theme-auto class on the root element", () => {
    const dark = css.slice(css.indexOf("prefers-color-scheme: dark"));
    expect(dark).toContain(":root.theme-auto {");
    expect(read("app/layout.tsx")).toContain("theme-auto");
  });
  it("collapses the nav below 900px and trims a long email", () => {
    expect(ui).toContain("@media (max-width:899px)");
    expect(ui).not.toContain("max-width:767px");
    expect(ui).toMatch(/\.sk-nav__email\{[^}]*text-overflow:ellipsis/);
  });
  it("styles the top bar and rules from the Bench tokens", () => {
    expect(ui).toMatch(/\.sk-nav\{[^}]*background:var\(--bar\)/);
    expect(ui).toMatch(/\.sk-nav__link\[aria-current="page"\]\{[^}]*border-bottom-color:var\(--mark\)/);
    expect(ui).toMatch(/\.sk-table th\{[^}]*border-bottom:2px solid var\(--rule\)/);
    expect(ui).not.toMatch(/\.sk-card\{[^}]*box-shadow/);
    expect(ui).toMatch(/\.sk-nav :focus-visible\{[^}]*outline-color:var\(--bar-on\)/);
  });
});
