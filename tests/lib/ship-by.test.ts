import { describe, expect, it } from "vitest";
import { dueCutoff, formatShipBy, isDueByTomorrow, noDeadlineNote, parseShipBy } from "@/lib/ship-by";

const now = new Date(2026, 11, 1, 10, 0); // Tue 1 Dec 2026, 10:00 local
const at = (d: number, h = 12, m = 0, s = 0) => new Date(2026, 11, d, h, m, s).toISOString();
// Strings the old lenient parser turned into dates: year 0, expanded years, and bare numbers.
const UNREADABLE = ["0000-01-01T00:00:00Z", "-010000-01-01T00:00:00Z", "+010000-01-01T00:00:00Z", "12", "3"];

describe("parseShipBy", () => {
  it.each([
    "2026-12-03",
    "2026-12-03T07:59Z",
    "2026-12-03T07:59:59Z",
    "2026-12-03T07:59:59.000Z",
    "2026-12-03T07:59:59+01:00",
    "2026-12-03T07:59:59.123-05:30",
    "0001-01-01T00:00:00Z",
    "9999-12-31T23:59:59Z",
  ])("reads the ISO 8601 string %s", (value) => expect(parseShipBy(value)).toBeInstanceOf(Date));

  it("reads the instant the string names", () =>
    expect(parseShipBy("2026-12-03T07:59:59.000Z")?.toISOString()).toBe("2026-12-03T07:59:59.000Z"));

  it.each([
    ...UNREADABLE,
    "2026-02-30T00:00:00Z",
    "2026-13-01T00:00:00Z",
    "2026-12-03 07:59:59Z",
    "0001-01-01T00:00:00+01:00",
    "9999-12-31T23:59:59-01:00",
    " 2026-12-03",
    "",
    1764748799000,
    null,
    undefined,
  ])("returns null for %s", (value) => expect(parseShipBy(value)).toBeNull());
});

describe("isDueByTomorrow", () => {
  it("includes overdue, today and tomorrow", () => {
    expect(isDueByTomorrow(new Date(2026, 10, 29, 12, 0).toISOString(), now)).toBe(true); // 29 Nov
    expect(isDueByTomorrow(at(1, 23), now)).toBe(true);
    expect(isDueByTomorrow(at(2, 23, 59, 59), now)).toBe(true);
  });
  it("excludes the day after tomorrow from its first second", () =>
    expect(isDueByTomorrow(at(3, 0, 0, 0), now)).toBe(false));
  it("is false with no deadline or an unreadable one", () => {
    for (const value of [null, undefined, "", "soon"]) expect(isDueByTomorrow(value, now)).toBe(false);
  });
  it("uses the calendar day, not 24 hours, across a clock change", () => {
    const beforeSpringForward = new Date(2027, 2, 13, 12, 0); // US DST starts 14 Mar 2027
    expect(dueCutoff(beforeSpringForward)).toEqual(new Date(2027, 2, 15, 0, 0, 0));
  });
});

describe("formatShipBy", () => {
  it.each([
    [at(1, 9), "Overdue", true],
    [at(1, 17), "Today", false],
    [at(2, 8), "Tomorrow", false],
    [at(5, 8), "Dec 5", false],
    [null, "No deadline", false],
    ["soon", "No deadline", false],
  ])("%s -> %s", (value, label, overdue) => expect(formatShipBy(value, now)).toEqual({ label, overdue }));

  it.each(UNREADABLE)("reads the unreadable deadline %s as no deadline, not due", (value) => {
    expect(formatShipBy(value, now)).toEqual({ label: "No deadline", overdue: false });
    expect(isDueByTomorrow(value, now)).toBe(false);
    expect(noDeadlineNote([{ channel: "amazon", shipBy: value }])).toBe("1 waiting order has no deadline (Amazon)");
  });
});

describe("noDeadlineNote", () => {
  it("is null when every order has a deadline", () =>
    expect(noDeadlineNote([{ channel: "amazon", shipBy: at(2) }])).toBeNull());
  it("counts and names the channels, alphabetically, once each", () =>
    expect(
      noDeadlineNote([
        { channel: "tiktok", shipBy: null },
        { channel: "shopify", shipBy: null },
        { channel: "shopify", shipBy: null },
        { channel: "tiktok", shipBy: "soon" },
        { channel: "amazon", shipBy: at(2) },
      ])
    ).toBe("4 waiting orders have no deadline (Shopify, TikTok Shop)"));
  it("uses the singular for one", () =>
    expect(noDeadlineNote([{ channel: "shopify", shipBy: null }])).toBe("1 waiting order has no deadline (Shopify)"));
});
