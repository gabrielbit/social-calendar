import { Suspense } from "react";
import { McpAuthorize } from "@/components/mcp/McpAuthorize";
import { Container } from "@/components/layout/Container";

export const metadata = {
  title: "Conectar un agente",
};

export default function McpAuthorizePage() {
  return (
    <Container className="flex min-h-[calc(100dvh-10rem)] items-center py-10">
      <Suspense fallback={<p className="w-full text-center text-ink-muted">Cargando…</p>}>
        <McpAuthorize />
      </Suspense>
    </Container>
  );
}
