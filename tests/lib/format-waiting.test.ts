import { describe, expect, it } from "vitest";
import { formatWaiting } from "@/lib/format-waiting";

const now = new Date("2026-11-20T12:00:00Z");
const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();

describe("formatWaiting", () => {
  it.each([
    [0.2, "Under 1 hour"], [1, "1 hour"], [9.7, "9 hours"], [23.9, "23 hours"],
    [24, "1 day"], [47, "1 day"], [48, "2 days"], [24 * 30, "30 days"],
  ])("%s hours ago reads %s", (hours, text) => expect(formatWaiting(ago(hours), now)).toBe(text));
  it("treats a future or unreadable date as under an hour", () => {
    expect(formatWaiting(ago(-5), now)).toBe("Under 1 hour");
    expect(formatWaiting("not a date", now)).toBe("Under 1 hour");
  });
});
