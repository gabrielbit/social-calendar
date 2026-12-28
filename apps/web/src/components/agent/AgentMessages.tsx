import Link from "next/link";
import { CalendarDays, Loader2 } from "lucide-react";
import {
  cardWhen,
  deleteSummary,
  parseMarkdown,
  type AgentCard,
  type AgentMessage,
  type DeleteCard,
  type Inline,
} from "@/lib/agent-chat";
import { profileMediaUrl } from "@/lib/profile-media";

function InlineText({ items }: { items: Inline[] }) {
  return items.map((item, index) => {
    if (item.kind === "bold") return <strong key={index} className="font-semibold">{item.text}</strong>;
    if (item.kind === "text") return <span key={index}>{item.text}</span>;
    const className = "font-medium text-accent underline underline-offset-2 hover:text-accent-hover";
    return item.href.startsWith("/") ? (
      <Link key={index} href={item.href} className={className}>{item.text}</Link>
    ) : (
      <a key={index} href={item.href} target="_blank" rel="noopener noreferrer" className={className}>{item.text}</a>
    );
  });
}

export function AssistantText({ text }: { text: string }) {
  return (
    <div className="space-y-2 break-words text-sm leading-relaxed text-ink">
      {parseMarkdown(text).map((block, index) => {
        if (block.kind === "p") {
          return (
            <p key={index}>
              {block.items.map((line, at) => (
                <span key={at}>{at > 0 ? <br /> : null}<InlineText items={line} /></span>
              ))}
            </p>
          );
        }
        const List = block.kind;
        return (
          <List key={index} className={`space-y-1 pl-5 ${List === "ul" ? "list-disc" : "list-decimal"}`}>
            {block.items.map((line, at) => <li key={at}><InlineText items={line} /></li>)}
          </List>
        );
      })}
    </div>
  );
}

const DELETE_STATUS: Record<Exclude<DeleteCard["status"], "pending" | "running">, string> = {
  done: "",
  dismissed: "No se borró.",
  expired: "Este pedido venció.",
};

function Card({ card, onResolve }: { card: AgentCard; onResolve: (actionId: string, confirm: boolean) => void }) {
  if (card.kind === "event") {
    const label = card.action === "created" ? "Creado" : card.action === "updated" ? "Actualizado" : null;
    return (
      <Link
        href={card.path}
        className="flex items-start gap-3 rounded-xl border border-border bg-canvas/60 p-3 transition-colors hover:border-accent/40"
      >
        <CalendarDays className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-ink">{card.title}</span>
          <span className="block text-xs text-ink-muted first-letter:uppercase">{cardWhen(card)}</span>
          {card.place ? <span className="block truncate text-xs text-ink-muted">{card.place}</span> : null}
        </span>
        {label ? <span className="shrink-0 text-xs text-emerald-300">{label}</span> : null}
      </Link>
    );
  }

  const open = card.status === "pending" || card.status === "running";
  const cancels = card.outcome === "cancelled";
  return (
    <div className="space-y-3 rounded-xl border border-border bg-canvas/60 p-3">
      <div>
        <p className="text-sm font-medium text-ink">{card.title}</p>
        <p className="text-xs text-ink-muted first-letter:uppercase">{cardWhen(card)}</p>
        <p className="mt-1.5 text-xs text-ink-muted">
          {open
            ? deleteSummary(card)
            : card.status === "done"
              ? cancels ? "Cancelado." : "Borrado."
              : DELETE_STATUS[card.status as "dismissed" | "expired"]}
        </p>
      </div>
      {open ? (
        <div className="flex gap-2">
          <button
            type="button"
            className="rounded-full bg-red-500/90 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-red-500 disabled:opacity-50"
            disabled={card.status === "running"}
            onClick={() => onResolve(card.actionId, true)}
          >
            {cancels ? "Cancelar evento" : "Borrar evento"}
          </button>
          <button
            type="button"
            className="btn-secondary px-3.5 py-1.5 text-xs"
            disabled={card.status === "running"}
            onClick={() => onResolve(card.actionId, false)}
          >
            Dejarlo
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function AgentMessageView({
  message,
  onResolve,
}: {
  message: AgentMessage;
  onResolve: (actionId: string, confirm: boolean) => void;
}) {
  if (message.role === "user") {
    return (
      <div className="ml-auto w-fit max-w-[85%] space-y-2 rounded-2xl rounded-br-md bg-accent-soft px-3.5 py-2 text-sm text-ink">
        {message.imageUrls.map((url) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={url} src={profileMediaUrl(url)} alt="Imagen que mandaste" className="max-h-48 rounded-lg" />
        ))}
        {message.content ? <p className="whitespace-pre-wrap break-words">{message.content}</p> : null}
      </div>
    );
  }
  return (
    <div className="space-y-2.5">
      <AssistantText text={message.content} />
      {message.cards.map((card, index) => (
        <Card key={card.kind === "delete" ? card.actionId : `${card.occurrenceId}-${index}`} card={card} onResolve={onResolve} />
      ))}
    </div>
  );
}

export function Working({ label }: { label: string }) {
  return (
    <p className="flex items-center gap-2 text-xs text-ink-muted">
      <Loader2 className="size-3.5 animate-spin text-agent" aria-hidden />
      {label}…
    </p>
  );
}
