"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { track } from "@/lib/analytics";
import {
  NOTIFICATIONS_EVENT,
  readSeenChanges,
  unreadChangeCount,
} from "@/lib/notifications";
import type { PlanChange } from "@/lib/social";
import { createClient } from "@/lib/supabase/client";

export function NotificationBell({ userId }: { userId: string }) {
  const path = usePathname();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let active = true;

    async function refresh() {
      const { data, error } = await createClient().rpc("plan_changes");
      if (!active || error) return;
      const changes = (data ?? []) as PlanChange[];
      if (path === "/notificaciones") {
        setUnread(0);
        return;
      }
      setUnread(unreadChangeCount(changes, readSeenChanges(userId)));
    }

    void refresh();
    window.addEventListener(NOTIFICATIONS_EVENT, refresh);
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener(NOTIFICATIONS_EVENT, refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [path, userId]);

  const label = unread > 0 ? `Notificaciones, ${unread} sin ver` : "Notificaciones";

  return (
    <Link
      href="/notificaciones"
      aria-label={label}
      onClick={() => track("nav", "abrir", "notificaciones")}
      className="relative flex size-8 items-center justify-center rounded-full text-ink-muted hover:bg-white/[0.04] hover:text-ink"
    >
      <Bell className="size-4" aria-hidden />
      {unread > 0 ? (
        <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-medium text-canvas">
          {unread > 9 ? "9+" : unread}
        </span>
      ) : null}
    </Link>
  );
}
