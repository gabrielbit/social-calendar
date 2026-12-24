"use client";

import { LogOut, Settings, Share2, Shield } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { shareProfileLink } from "@/components/agenda/ShareBar";
import { track } from "@/lib/analytics";
import { createClient } from "@/lib/supabase/client";

type AccountMenuProps = {
  name: string;
  avatarUrl: string | null;
  profilePath: string;
  isAdmin?: boolean;
};

export function AccountMenu({ name, avatarUrl, profilePath, isAdmin = false }: AccountMenuProps) {
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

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

  async function logout() {
    track("cuenta", "cerrar", "sesion");
    const supabase = createClient();
    await supabase.auth.signOut();
    window.location.href = "/";
  }

  async function shareProfile() {
    if (!profilePath.startsWith("/a/")) return;
    const result = await shareProfileLink(name, profilePath);
    if (result === "cancelled") return;
    track("cuenta", "compartir", "perfil", { valor: result });
    if (result !== "copied") return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        className="flex size-8 cursor-pointer items-center justify-center overflow-hidden rounded-full bg-accent text-xs font-medium text-canvas"
        aria-label="Tu cuenta"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((current) => !current)}
      >
        {avatarUrl ? (
          <Image src={avatarUrl} alt="" width={32} height={32} unoptimized className="size-8 object-cover" />
        ) : (
          <span aria-hidden>{initials(name)}</span>
        )}
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-2 w-56 rounded-xl border border-border bg-surface p-1 shadow-md"
        >
          <p className="truncate px-3 py-2 text-xs text-ink-muted">{name}</p>
          {profilePath.startsWith("/a/") ? (
            <button
              type="button"
              role="menuitem"
              onClick={() => void shareProfile()}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-ink hover:bg-white/[0.04]"
            >
              <Share2 className="size-4 text-ink-faint" aria-hidden />
              {copied ? "Enlace copiado" : "Compartir mi perfil"}
            </button>
          ) : null}
          {isAdmin ? (
            <Link
              href="/admin"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-ink hover:bg-white/[0.04]"
            >
              <Shield className="size-4 text-ink-faint" aria-hidden />
              Admin
            </Link>
          ) : null}
          <Link
            href="/settings"
            role="menuitem"
            onClick={() => {
              track("cuenta", "abrir", "ajustes");
              setOpen(false);
            }}
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-ink hover:bg-white/[0.04]"
          >
            <Settings className="size-4 text-ink-faint" aria-hidden />
            Ajustes
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => void logout()}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm text-ink hover:bg-white/[0.04]"
          >
            <LogOut className="size-4 text-ink-faint" aria-hidden />
            Cerrar sesión
          </button>
        </div>
      ) : null}
    </div>
  );
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((part) => part.charAt(0).toUpperCase()).join("") || "?";
}
