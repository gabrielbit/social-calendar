import { toZonedTime } from "date-fns-tz";
import { format } from "date-fns";

function localDay(date: Date): string {
  return format(date, "yyyy-MM-dd");
}

/** La fecha de cierre se compara con el inicio de la serie, no con la ocurrencia abierta. */
export function recurrenceUntilMinDay(opts: {
  startsAt: Date;
  seriesStartsAt?: string | null;
  timezone: string;
}): string {
  if (opts.seriesStartsAt) return localDay(toZonedTime(opts.seriesStartsAt, opts.timezone));
  return localDay(opts.startsAt);
}
