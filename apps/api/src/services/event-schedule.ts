import { expandRrule } from "@agenda/domain";

type Schedule = {
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  timezone: string;
  rrule: string | null;
};

function expand(schedule: Schedule, horizonEnd: Date) {
  const startsAt = new Date(schedule.starts_at);
  const endsAt = new Date(schedule.ends_at);
  if (endsAt < startsAt) throw new Error("El fin no puede ser anterior al inicio.");
  if (schedule.rrule && horizonEnd.getUTCFullYear() - startsAt.getUTCFullYear() > 50) {
    throw new Error("El inicio de la serie es demasiado antiguo. Revisá el año.");
  }
  return expandRrule({
    startsAt,
    endsAt,
    horizonEnd,
    rrule: schedule.rrule,
    allDay: schedule.all_day,
    timezone: schedule.timezone,
  });
}

function cadence(rrule: string | null) {
  const freq = /FREQ=(DAILY|WEEKLY|MONTHLY)/i.exec(rrule ?? "")?.[1]?.toUpperCase();
  return `${freq}:${Number(/INTERVAL=(\d+)/i.exec(rrule ?? "")?.[1] ?? 1)}`;
}

/**
 * Match the nominal times of the OLD rule, not row positions in the database:
 * missing dates, moved exceptions and cancellations must not shift the series.
 * Reserve dates still present first, then match a change of time on the same
 * day. Only carry the ordinal across a move when the cadence is unchanged.
 */
export function planSchedule(next: Schedule, previous?: Schedule, now = new Date()) {
  const horizon = new Date(Math.max(now.getTime(), Date.parse(next.starts_at)));
  horizon.setUTCFullYear(horizon.getUTCFullYear() + 1);
  const seeds = expand(next, horizon);
  if (!seeds.length) throw new Error("La repetición no incluye ninguna fecha.");
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: next.timezone });
  const previousHorizon = new Date(Math.max(now.getTime(), Date.parse(previous?.starts_at ?? next.starts_at)));
  previousHorizon.setUTCFullYear(previousHorizon.getUTCFullYear() + 1);
  const old = previous ? expand(previous, previousHorizon) : [];
  const remaining = new Set(old.map(seed => seed.startsAt.getTime()));
  const byDay = new Map(old.map(seed => [day.format(seed.startsAt), seed.startsAt.getTime()]));
  const matches = new Map<number, number>();

  function reserve(index: number, time?: number) {
    if (time !== undefined && !matches.has(index) && remaining.delete(time)) matches.set(index, time);
  }

  seeds.forEach((seed, index) => reserve(index, seed.startsAt.getTime()));
  seeds.forEach((seed, index) => reserve(index, byDay.get(day.format(seed.startsAt))));
  if (previous && !previous.rrule) reserve(0, old[0]?.startsAt.getTime());
  if (previous && cadence(previous.rrule) === cadence(next.rrule)) {
    seeds.forEach((_, index) => reserve(index, old[index]?.startsAt.getTime()));
  }

  return seeds.flatMap((seed, index) => {
    // A series change doesn't rewrite or backfill historical dates.
    if (previous?.rrule && next.rrule && seed.endsAt <= now) return [];
    const before = matches.get(index);
    return {
      previous_starts_at: before === undefined ? null : new Date(before).toISOString(),
      starts_at: seed.startsAt.toISOString(),
      ends_at: seed.endsAt.toISOString(),
      all_day: seed.allDay,
      timezone: seed.timezone,
    };
  });
}
