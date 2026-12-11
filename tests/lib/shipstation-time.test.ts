import { describe, it, expect } from "vitest";
import { parseShipStationDate, formatShipStationDate } from "@/lib/shipstation-time";

describe("parseShipStationDate", () => {
  it("reads a PDT timestamp with ShipStation's 7-digit fraction as Pacific time", () => {
    // Walmart PO 129126395193699: Walmart reports 2026-09-19T23:27:26.598Z.
    expect(parseShipStationDate("2026-09-19T16:27:26.5970000").toISOString()).toBe(
      "2026-09-19T23:27:26.597Z"
    );
  });

  it("reads a PST timestamp as UTC-8", () => {
    expect(parseShipStationDate("2026-01-15T08:00:00.0000000").toISOString()).toBe(
      "2026-01-15T16:00:00.000Z"
    );
  });

  it("accepts a timestamp without fractional seconds", () => {
    expect(parseShipStationDate("2026-09-19T16:27:26").toISOString()).toBe("2026-09-19T23:27:26.000Z");
    expect(parseShipStationDate("2026-01-15T08:00:00").toISOString()).toBe("2026-01-15T16:00:00.000Z");
  });

  it("accepts a short fraction and a space separator", () => {
    expect(parseShipStationDate("2026-09-19 16:27:26.5").toISOString()).toBe("2026-09-19T23:27:26.500Z");
  });

  it("rolls over to the next UTC day", () => {
    expect(parseShipStationDate("2026-12-31T20:00:00").toISOString()).toBe("2027-01-01T04:00:00.000Z");
  });

  it("switches offset at the spring-forward boundary", () => {
    expect(parseShipStationDate("2026-03-08T01:59:59").toISOString()).toBe("2026-03-08T09:59:59.000Z");
    expect(parseShipStationDate("2026-03-08T03:00:00").toISOString()).toBe("2026-03-08T10:00:00.000Z");
  });

  it("moves a wall time inside the spring-forward gap forward by an hour", () => {
    // 02:30 never happens on 2026-03-08 in Los Angeles; read it as 03:30 PDT.
    expect(parseShipStationDate("2026-03-08T02:30:00").toISOString()).toBe("2026-03-08T10:30:00.000Z");
  });

  it("switches offset at the fall-back boundary", () => {
    expect(parseShipStationDate("2026-11-01T00:30:00").toISOString()).toBe("2026-11-01T07:30:00.000Z");
    expect(parseShipStationDate("2026-11-01T02:30:00").toISOString()).toBe("2026-11-01T10:30:00.000Z");
  });

  it("reads the repeated fall-back hour as its first (PDT) occurrence", () => {
    expect(parseShipStationDate("2026-11-01T01:30:00").toISOString()).toBe("2026-11-01T08:30:00.000Z");
  });

  it("honors an explicit offset or Z instead of assuming Pacific", () => {
    expect(parseShipStationDate("2026-09-19T23:27:26Z").toISOString()).toBe("2026-09-19T23:27:26.000Z");
    expect(parseShipStationDate("2026-09-19T16:27:26-07:00").toISOString()).toBe(
      "2026-09-19T23:27:26.000Z"
    );
  });

  it("throws on a value it can't read", () => {
    expect(() => parseShipStationDate("not a date")).toThrow('Unrecognized ShipStation date: "not a date"');
  });
});

describe("formatShipStationDate", () => {
  it("writes a PDT instant as Pacific wall time", () => {
    expect(formatShipStationDate(new Date("2026-09-19T23:27:26.598Z"))).toBe("2026-09-19 16:27:26");
    expect(formatShipStationDate(new Date("2026-07-02T00:00:00Z"))).toBe("2026-07-01 17:00:00");
  });

  it("writes a PST instant as Pacific wall time", () => {
    expect(formatShipStationDate(new Date("2026-01-01T05:00:00Z"))).toBe("2025-12-31 21:00:00");
  });

  it("round-trips through parseShipStationDate to the second", () => {
    const instant = new Date("2026-03-08T10:15:00Z");
    expect(parseShipStationDate(formatShipStationDate(instant)).getTime()).toBe(instant.getTime());
  });
});
