import assert from "node:assert/strict";
import { test } from "node:test";
import { toZonedTime } from "date-fns-tz";
import { recurrenceUntilMinDay } from "../event-recurrence";

const timezone = "America/Argentina/Buenos_Aires";

test("al editar una ocurrencia posterior, el cierre puede ser anterior a esa fecha", () => {
  const occurrenceStart = toZonedTime("2027-01-05T13:30:00.000Z", timezone);
  assert.equal(
    recurrenceUntilMinDay({
      startsAt: occurrenceStart,
      seriesStartsAt: "2026-12-15T13:30:00.000Z",
      timezone,
    }),
    "2026-12-15",
  );
  assert.equal("2026-12-22" < "2026-12-15", false);
  assert.equal("2026-12-22" < "2027-01-05", true);
});

test("al crear, el cierre no puede ser anterior al inicio elegido", () => {
  const startsAt = toZonedTime("2027-01-05T13:30:00.000Z", timezone);
  assert.equal(recurrenceUntilMinDay({ startsAt, timezone }), "2027-01-05");
});
