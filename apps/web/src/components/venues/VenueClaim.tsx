"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { VenueClaimSchema } from "@agenda/domain";
import { Modal } from "@/components/layout/Modal";
import { track } from "@/lib/analytics";
import { clientApiDelete, clientApiGet, clientApiPost } from "@/lib/api-client";
import { socialLoginUrl } from "@/lib/social-login";

type Claim = {
  status: "pending" | "approved" | "rejected" | "cancelled";
  resolutionNote: string | null;
};

type VenueClaimProps = {
  slug: string;
  venueName: string;
  loggedIn: boolean;
  /** Quien ya lo administra pide la verificación, no el control. */
  isOwner: boolean;
};

export function VenueClaim({ slug, venueName, loggedIn, isOwner }: VenueClaimProps) {
  const router = useRouter();
  const [claim, setClaim] = useState<Claim | null>(null);
  const [ready, setReady] = useState(!loggedIn);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ role: "", contact: "", message: "" });

  useEffect(() => {
    if (!loggedIn) return;
    let current = true;
    clientApiGet<{ claim: Claim | null }>(`/venues/${slug}/claim`)
      .then((result) => {
        if (!current) return;
        setClaim(result.claim);
        setReady(true);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [loggedIn, slug]);

  if (!ready) return null;

  function start() {
    if (!loggedIn) {
      track("lugar", "pedir", "acceso", { valor: "reclamo" });
      router.push(socialLoginUrl("return"));
      return;
    }
    setError(null);
    setOpen(true);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = VenueClaimSchema.safeParse(form);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Revisá los datos.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await clientApiPost<{ claim: Claim }>(`/venues/${slug}/claim`, parsed.data);
      track("lugar", "enviar", "reclamo");
      setClaim(result.claim);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo enviar el pedido");
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      await clientApiDelete(`/venues/${slug}/claim`);
      track("lugar", "cancelar", "reclamo");
      setClaim(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cancelar el pedido");
    } finally {
      setBusy(false);
    }
  }

  const linkClass =
    "text-ink underline decoration-divider underline-offset-4 hover:text-accent-300 disabled:opacity-50";

  return (
    <div className="text-sm text-ink-muted">
      {claim?.status === "pending" ? (
        <p>
          {isOwner ? "Tu pedido de verificación está en revisión." : "Tu pedido para administrar este lugar está en revisión."}{" "}
          <button type="button" className={linkClass} disabled={busy} onClick={() => void cancel()}>
            Cancelar pedido
          </button>
        </p>
      ) : (
        <p className="text-pretty">
          {claim?.status === "rejected"
            ? `No aprobamos tu pedido.${claim.resolutionNote ? ` ${claim.resolutionNote}` : ""} `
            : isOwner
              ? "¿Trabajás en este lugar? "
              : "¿Este lugar es tuyo? "}
          <button type="button" className={linkClass} onClick={start}>
            {claim?.status === "rejected" ? "Pedirlo de nuevo" : isOwner ? "Verificarlo" : "Administrar este perfil"}
          </button>
        </p>
      )}
      {error && !open ? <p role="alert" className="mt-1 text-red-400">{error}</p> : null}

      {open ? (
        <Modal
          title={isOwner ? "Verificar el lugar" : "Administrar este perfil"}
          description={
            isOwner
              ? `Confirmamos que trabajás en ${venueName} y le sumamos la marca de verificado.`
              : `Confirmamos que trabajás en ${venueName} y te pasamos el control del perfil.`
          }
          onClose={() => setOpen(false)}
        >
          <form onSubmit={(event) => void submit(event)} className="space-y-4 overflow-y-auto px-5 pb-5" noValidate>
            <label className="block text-sm text-ink-muted">
              ¿Qué hacés en el lugar?
              <input
                type="text"
                maxLength={80}
                className="input-field mt-1"
                placeholder="Dueña, programación, prensa…"
                value={form.role}
                onChange={(event) => setForm({ ...form, role: event.target.value })}
              />
            </label>
            <label className="block text-sm text-ink-muted">
              Teléfono o email para confirmarlo
              <input
                type="text"
                maxLength={200}
                className="input-field mt-1"
                placeholder="Mejor si figura en la web o el Instagram del lugar"
                value={form.contact}
                onChange={(event) => setForm({ ...form, contact: event.target.value })}
              />
            </label>
            <label className="block text-sm text-ink-muted">
              Algo más que nos ayude (opcional)
              <textarea
                rows={3}
                maxLength={1000}
                className="input-field mt-1"
                value={form.message}
                onChange={(event) => setForm({ ...form, message: event.target.value })}
              />
            </label>
            {error ? <p role="alert" className="text-sm text-red-400">{error}</p> : null}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>
                Volver
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                {busy ? "Enviando…" : "Enviar pedido"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
