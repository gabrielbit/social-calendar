"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Container } from "@/components/layout/Container";

export function SiteFooter() {
  const pathname = usePathname();
  if (pathname.startsWith("/e/") || pathname.startsWith("/como-funciona")) return null;

  return (
    <footer className="relative border-t border-border pb-[env(safe-area-inset-bottom)]">
      <Container className="flex flex-col items-center gap-2 py-10 text-center text-sm text-ink-faint">
        <p>Agenda — eventos con atribución</p>
        <Link href="/como-funciona" className="text-ink-muted transition-colors hover:text-ink">
          Cómo funciona
        </Link>
      </Container>
    </footer>
  );
}
