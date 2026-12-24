"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Changes } from "@/components/social/Updates";
import { track } from "@/lib/analytics";
import {
  NOTIFICATIONS_EVENT,
  markChangesSeen,
  readSeenChanges,
  unreadChangeCount,
} from "@/lib/notifications";
import type { PlanChange } from "@/lib/social";
import { createClient } from "@/lib/supabase/client";

export function NotificationBell({ userId }: { userId: string }) {
  const path = usePathname();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [changes, setChanges] = useState<PlanChange[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;

    async function refresh() {
      const next = await loadChanges();
      if (!active || !next) return;
      setChanges(next);
      setLoaded(true);
      if (path === "/notificaciones") {
        setUnread(0);
        return;
      }
      setUnread(unreadChangeCount(next, readSeenChanges(userId)));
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

  useEffect(() => {
    if (!open) return;

    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  async function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    track("nav", "abrir", "notificaciones");
    setOpen(true);
    const next = await loadChanges();
    if (!next) return;
    setChanges(next);
    setLoaded(true);
    markChangesSeen(userId, next);
    setUnread(0);
  }

  const label = unread > 0 ? `Notificaciones, ${unread} sin ver` : "Notificaciones";

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => void toggle()}
        className="relative flex size-8 items-center justify-center rounded-full text-ink-muted hover:bg-white/[0.04] hover:text-ink"
      >
        <Bell className="size-4" aria-hidden />
        {unread > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-medium text-canvas">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label="Notificaciones"
          className="fixed inset-x-3 top-[calc(3.5rem+env(safe-area-inset-top)+0.5rem)] z-50 rounded-xl border border-border bg-surface p-3 shadow-md sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[22rem]"
        >
          <p className="mb-2 px-1 text-sm font-medium text-ink">Notificaciones</p>
          <div className="max-h-[min(24rem,60vh)] overflow-y-auto">
            {!loaded ? (
              <p className="px-1 py-2 text-sm text-ink-muted">Cargando…</p>
            ) : changes.length ? (
              <Changes changes={changes} />
            ) : (
              <p className="px-1 py-2 text-sm text-ink-muted">No hay cambios para revisar.</p>
            )}
          </div>
          <Link
            href="/notificaciones"
            onClick={() => {
              track("notificaciones", "abrir", "seccion");
              setOpen(false);
            }}
            className="mt-2 block rounded-lg px-1 py-2 text-sm text-accent hover:bg-white/[0.04]"
          >
            Ver todas las notificaciones
          </Link>
        </div>
      ) : null}
    </div>
  );
}

async function loadChanges() {
  const { data, error } = await createClient().rpc("plan_changes");
  if (error) return null;
  return (data ?? []) as PlanChange[];
}
