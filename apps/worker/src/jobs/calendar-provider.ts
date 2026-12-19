export type Provider = "google" | "microsoft";
export type Content = {
  occurrenceId: string;
  title: string;
  location: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  allDay: boolean;
};
export type Task = {
  sync_id: string;
  external_event_id: string | null;
  version: string | null;
  content: Content | null;
  uncertain?: boolean;
};
type Remote = {
  id: string;
  etag?: string;
  "@odata.etag"?: string;
  changeKey?: string;
  status?: string;
  extendedProperties?: { private?: { agendaCopy?: string } };
  singleValueExtendedProperties?: { id: string; value: string }[];
};

const graphProperty = "String {3cf66553-b2d9-4564-a822-8bade6419f52} Name AgendaCopy";
const googleRoot = "https://www.googleapis.com/calendar/v3/calendars";
const graphRoot = "https://graph.microsoft.com/v1.0/me/calendars";
export class Reconnect extends Error {}
export class Expired extends Error {}

function localDateTime(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).format(new Date(iso)).replace(" ", "T");
}

function times(provider: Provider, content: Content) {
  const { startsAt, endsAt, timezone: timeZone, allDay } = content;
  if (!allDay && provider === "google") {
    return { start: { dateTime: startsAt, timeZone }, end: { dateTime: endsAt, timeZone } };
  }
  const start = localDateTime(startsAt, timeZone);
  const end = localDateTime(endsAt, timeZone);
  if (!allDay) return {
    start: { dateTime: start, timeZone }, end: { dateTime: end, timeZone }, isAllDay: false,
  };
  const first = start.slice(0, 10);
  const last = end.slice(0, 10);
  const exclusive = last > first && end.endsWith("T00:00:00") ? last
    : new Date(Date.parse(last) + 86_400_000).toISOString().slice(0, 10);
  if (provider === "google") return { start: { date: first }, end: { date: exclusive } };
  return {
    isAllDay: true, start: { dateTime: `${first}T00:00:00`, timeZone },
    end: { dateTime: `${exclusive}T00:00:00`, timeZone },
  };
}

export class CalendarProvider {
  constructor(
    private readonly provider: Provider,
    private readonly token: string,
    private readonly appUrl: string,
  ) {}

  private async request(method: string, url: string, body?: object, etag?: string) {
    const res = await fetch(url, {
      method, redirect: "error", signal: AbortSignal.timeout(12_000),
      headers: {
        Authorization: `Bearer ${this.token}`,
        ...(body && { "Content-Type": "application/json" }),
        ...(etag && { "If-Match": etag }),
      },
      body: body && JSON.stringify(body),
    });
    if (res.status === 401) throw new Expired();
    if (res.status === 403) {
      const error = await res.json().catch(() => null) as { error?: { errors?: { reason?: string }[] } };
      const reason = error?.error?.errors?.[0]?.reason ?? "";
      if (!/limit|quota/i.test(reason)) throw new Reconnect();
    }
    if ((res.status === 404 || res.status === 410) && (method === "GET" || method === "DELETE")) {
      return null;
    }
    if (!res.ok) throw new Error(`Calendario: HTTP ${res.status}`);
    return res.status === 204 ? null : res.json() as Promise<Remote & { value?: Remote[] }>;
  }

  async createCalendar() {
    const name = "Agenda Comunidad · Voy";
    const result = this.provider === "google"
      ? await this.request("POST", googleRoot, { summary: name })
      : await this.request("POST", graphRoot, { name });
    if (!result?.id || result.id === "primary") throw new Error("No se pudo crear el calendario separado");
    return result.id;
  }

  // Se buscan sólo copias de la app, incluso si se perdió el acuse del POST.
  private async locate(base: string, task: Task): Promise<Remote | null> {
    const google = this.provider === "google";
    let id = task.external_event_id;
    if (!id && google) id = task.sync_id.replaceAll("-", "");
    if (!id) {
      const query = new URLSearchParams({
        $filter: `singleValueExtendedProperties/any(ep: ep/id eq '${graphProperty}' and ep/value eq '${task.sync_id}')`,
        $select: "id", $top: "1",
      });
      const matches = await this.request("GET", `${base}?${query}`);
      if (!matches) throw new Reconnect();
      id = matches.value?.[0]?.id ?? null;
    }
    if (!id) return null;
    const projection = google
      ? new URLSearchParams({ fields: "id,etag,status,extendedProperties/private" })
      : new URLSearchParams({
        $select: "id,changeKey",
        $expand: `singleValueExtendedProperties($filter=id eq '${graphProperty}')`,
      });
    const current = await this.request("GET", `${base}/${encodeURIComponent(id)}?${projection}`);
    if (!current || current.status === "cancelled") return null;
    const marker = google ? current.extendedProperties?.private?.agendaCopy
      : current.singleValueExtendedProperties?.find((item) => item.id === graphProperty)?.value;
    if (marker !== task.sync_id || current.id !== id) throw new Error("Copia sin marca de propiedad");
    return current;
  }

  async reconcile(calendarId: string, task: Task, prepare: () => Promise<boolean> = async () => true) {
    if (!calendarId || calendarId === "primary") throw new Error("Se requiere un calendario separado");
    const google = this.provider === "google";
    const base = `${google ? googleRoot : graphRoot}/${encodeURIComponent(calendarId)}/events`;
    const current = await this.locate(base, task);
    if (!current && task.uncertain) throw new Error("Esperando confirmación de la escritura anterior");
    const path = current ? `${base}/${encodeURIComponent(current.id)}` : base;
    const etag = current?.etag ?? current?.["@odata.etag"];
    if (!task.content) {
      if (current) {
        if (!await prepare()) return undefined;
        await this.request("DELETE", path, undefined, etag);
      }
      return null;
    }
    // Si la copia conocida se borró fuera de la app, liberar su ID antes
    // de reservar uno nuevo: Google no reutiliza IDs de eventos eliminados.
    if (task.external_event_id && !current) return null;

    const { title, occurrenceId, location } = task.content;
    const url = new URL(`/e/${occurrenceId}`, this.appUrl).href;
    const when = times(this.provider, task.content);
    const body = google ? {
      summary: title, location, description: url, ...when,
      ...(!current && {
        id: task.sync_id.replaceAll("-", ""),
        extendedProperties: { private: { agendaCopy: task.sync_id } },
      }),
    } : {
      subject: title, location: { displayName: location }, body: { contentType: "text", content: url }, ...when,
      ...(!current && {
        transactionId: task.sync_id,
        singleValueExtendedProperties: [{ id: graphProperty, value: task.sync_id }],
      }),
    };
    if (!await prepare()) return undefined;
    const result = await this.request(current ? "PATCH" : "POST", path, body, etag);
    if (!result?.id) throw new Error("Proveedor sin identificador de copia");
    return { id: result.id, version: result.etag ?? result["@odata.etag"] ?? result.changeKey ?? null };
  }
}
