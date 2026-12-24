import type { PlanChange } from "@/lib/social";

export const NOTIFICATIONS_EVENT = "agenda:notifications";

export function notificationSeenKey(userId: string) {
  return `agenda:notif-seen:${userId}`;
}

export function changeFingerprint(change: PlanChange) {
  return `${change.occurrence_id}:${JSON.stringify(change.previous)}:${JSON.stringify(change.current_details)}`;
}

export function unreadChangeCount(changes: PlanChange[], seen: Iterable<string>) {
  const known = new Set(seen);
  return changes.filter((change) => !known.has(changeFingerprint(change))).length;
}

export function readSeenChanges(userId: string): string[] {
  try {
    const raw = localStorage.getItem(notificationSeenKey(userId));
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) && parsed.every((item) => typeof item === "string") ? parsed : [];
  } catch {
    return [];
  }
}

export function markChangesSeen(userId: string, changes: PlanChange[]) {
  try {
    localStorage.setItem(notificationSeenKey(userId), JSON.stringify(changes.map(changeFingerprint)));
  } catch {
    // The badge can stay until storage is available.
  }
  window.dispatchEvent(new Event(NOTIFICATIONS_EVENT));
}

export function notifyChangesUpdated() {
  window.dispatchEvent(new Event(NOTIFICATIONS_EVENT));
}
