/**
 * ShipStation's V1 API speaks US Pacific time in both directions: "The time
 * zone represented in all responses is PST/PDT" and requests should be
 * submitted in PST/PDT too (https://www.shipstation.com/docs/api/requirements/).
 * Its timestamps carry no offset -- e.g. "2026-09-19T16:27:26.5970000" --
 * so `new Date(value)` on a UTC server reads them 7-8 hours early. These
 * helpers convert between those wall-clock strings and real instants,
 * following Los Angeles daylight saving time.
 */

const SHIPSTATION_TIME_ZONE = "America/Los_Angeles";
const HOUR_MS = 60 * 60 * 1000;

const LOCAL_TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?$/;

const pacificFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: SHIPSTATION_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function pacificWallClock(instantMs: number): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const part of pacificFormatter.formatToParts(new Date(instantMs))) {
    fields[part.type] = part.value;
  }
  return fields;
}

// Los Angeles's offset from UTC at an instant, in ms (e.g. -7h during PDT).
function pacificOffsetMs(instantMs: number): number {
  const wall = pacificWallClock(instantMs);
  const wallAsUtc = Date.UTC(
    Number(wall.year),
    Number(wall.month) - 1,
    Number(wall.day),
    Number(wall.hour),
    Number(wall.minute),
    Number(wall.second)
  );
  return wallAsUtc - Math.floor(instantMs / 1000) * 1000;
}

/**
 * Read a ShipStation timestamp as an instant. Offset-less values are Pacific
 * wall time; a value that already names an offset (or Z) is trusted as-is.
 * Around daylight-saving changes this resolves the way Temporal's
 * "compatible" disambiguation does: the repeated fall-back hour reads as its
 * first (PDT) occurrence, and a wall time skipped by spring-forward moves
 * forward by the gap.
 */
export function parseShipStationDate(value: string): Date {
  const match = LOCAL_TIMESTAMP.exec(value.trim());

  if (!match) {
    const withOffset = new Date(value);
    if (/(Z|[+-]\d{2}:?\d{2})$/i.test(value.trim()) && !Number.isNaN(withOffset.getTime())) {
      return withOffset;
    }
    throw new Error(`Unrecognized ShipStation date: "${value}"`);
  }

  const [, year, month, day, hour = "0", minute = "0", second = "0", fraction = ""] = match;
  const wallAsUtc = Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
    Number(fraction.slice(0, 3).padEnd(3, "0"))
  );

  // Any DST change within a day of the wall time is captured by the offsets
  // either side of it; keep each candidate whose offset holds at the
  // instant it produces.
  const offsetBefore = pacificOffsetMs(wallAsUtc - 24 * HOUR_MS);
  const offsetAfter = pacificOffsetMs(wallAsUtc + 24 * HOUR_MS);
  const valid = [offsetBefore, offsetAfter]
    .map((offset) => wallAsUtc - offset)
    .filter((instant) => wallAsUtc - pacificOffsetMs(instant) === instant);

  if (valid.length > 0) {
    return new Date(Math.min(...valid));
  }
  // Skipped by spring-forward: apply the pre-change offset, landing after the gap.
  return new Date(wallAsUtc - offsetBefore);
}

/**
 * Write an instant as the Pacific wall-clock string ShipStation expects in
 * query parameters such as `modifyDateStart` ("yyyy-mm-dd hh:mm:ss").
 */
export function formatShipStationDate(date: Date): string {
  const wall = pacificWallClock(date.getTime());
  return `${wall.year}-${wall.month}-${wall.day} ${wall.hour}:${wall.minute}:${wall.second}`;
}
