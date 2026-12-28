"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, ChevronUp, ImagePlus, Minus, Square, SquarePen, X } from "lucide-react";
import { AgentMark } from "@/components/agent/AgentMark";
import { AgentMessageView, AssistantText, Working } from "@/components/agent/AgentMessages";
import { useChatFrame, useKeyboardInset, type Edge } from "@/components/agent/chatFrame";
import { useAgentChat } from "@/components/agent/useAgentChat";
import { imageFromClipboard, uploadEventImage } from "@/lib/media";
import { shrinkImage } from "@/lib/shrink-image";
import { cn } from "@/lib/utils";

const MAX_IMAGES = 4;
const HIDDEN = /^\/(auth|onboarding|mcp)(\/|$)/;

const EXAMPLES = [
  "¿Qué hay para hacer este finde?",
  "Creá una cena en casa el viernes a las 21",
  "Mostrame mis próximos eventos",
];

const EDGES: Array<{ edge: Edge; className: string }> = [
  { edge: "n", className: "inset-x-3 top-0 h-1.5 cursor-ns-resize" },
  { edge: "s", className: "inset-x-3 bottom-0 h-1.5 cursor-ns-resize" },
  { edge: "e", className: "inset-y-3 right-0 w-1.5 cursor-ew-resize" },
  { edge: "w", className: "inset-y-3 left-0 w-1.5 cursor-ew-resize" },
  { edge: "nw", className: "left-0 top-0 size-3 cursor-nwse-resize" },
  { edge: "ne", className: "right-0 top-0 size-3 cursor-nesw-resize" },
  { edge: "sw", className: "bottom-0 left-0 size-3 cursor-nesw-resize" },
  { edge: "se", className: "bottom-0 right-0 size-3 cursor-nwse-resize" },
];

type Attachment = { id: string; preview: string; url: string | null };

const iconButton =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-white/5 hover:text-ink disabled:opacity-40";

export function AgentChat() {
  const pathname = usePathname();
  const chat = useAgentChat();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [images, setImages] = useState<Attachment[]>([]);
  const { frame, moveFrom, resizeFrom } = useChatFrame(open);
  const keyboard = useKeyboardInset(open && !frame);
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  const { load, ready, messages, partial, activity, sending, error } = chat;
  const uploading = images.some((image) => !image.url);
  const canSend = !sending && !uploading && Boolean(text.trim() || images.length);

  useEffect(() => {
    if (open && !ready) void load();
  }, [open, ready, load]);

  // Sigue el final mientras se escribe, salvo que la persona haya subido a leer.
  useEffect(() => {
    if (open && pinned.current) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [open, messages, partial, activity, error, keyboard]);

  useEffect(() => {
    const element = input.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 140)}px`;
  }, [text, open, frame?.w]);

  if (HIDDEN.test(pathname)) return null;

  async function attach(files: File[]) {
    setOpen(true);
    chat.setError(null);
    for (const file of files.slice(0, MAX_IMAGES - images.length)) {
      const id = crypto.randomUUID();
      const preview = URL.createObjectURL(file);
      setImages((current) => [...current, { id, preview, url: null }]);
      try {
        const url = await uploadEventImage(await shrinkImage(file));
        setImages((current) => current.map((image) => (image.id === id ? { ...image, url } : image)));
      } catch (err) {
        setImages((current) => current.filter((image) => image.id !== id));
        chat.setError(err instanceof Error ? err.message : "No se pudo subir la imagen");
      }
    }
  }

  async function submit(value = text) {
    const message = value.trim();
    if (sending || uploading || (!message && !images.length)) return;
    const sent = images;
    pinned.current = true;
    setOpen(true);
    setText("");
    setImages([]);
    const saved = await chat.send(message, sent.flatMap((image) => image.url ?? []));
    if (saved) {
      for (const image of sent) URL.revokeObjectURL(image.preview);
      return;
    }
    setText((current) => current || message);
    setImages((current) => (current.length ? current : sent));
  }

  return (
    <section
      aria-label="Asistente"
      data-agent-chat={open ? "open" : "closed"}
      // El nodo raíz no cambia al abrir: así el campo no se desmonta a mitad de una tecla.
      className={cn(
        "fixed z-overlay flex flex-col border border-border bg-surface shadow-ds-lg",
        open
          ? frame
            ? "overflow-hidden rounded-2xl"
            : "inset-x-0 h-[min(85dvh,calc(100dvh-4.5rem))] overflow-hidden rounded-t-2xl sm:opacity-0"
          : "bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 w-[min(22rem,calc(100vw-2rem))] rounded-3xl",
      )}
      style={
        open
          ? frame
            ? { left: frame.x, top: frame.y, width: frame.w, height: frame.h }
            : { bottom: keyboard, maxHeight: keyboard ? `calc(100dvh - ${keyboard}px - 4rem)` : undefined }
          : undefined
      }
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          setOpen(false);
          input.current?.blur();
        }
      }}
    >
      {open && frame
        ? EDGES.map(({ edge, className }) => (
            <div
              key={edge}
              aria-hidden
              className={cn("absolute z-raised touch-none", className)}
              onPointerDown={(event) => resizeFrom(edge, event)}
            />
          ))
        : null}

      {open ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div
            className={cn("flex items-center gap-2 border-b border-border px-3 py-2", frame && "cursor-move touch-none select-none")}
            onPointerDown={moveFrom}
          >
            <AgentMark size="sm" />
            <h2 className="flex-1 text-sm font-medium text-ink">Asistente</h2>
            <button
              type="button"
              className={iconButton}
              onClick={() => {
                chat.reset();
                input.current?.focus();
              }}
              disabled={sending || messages.length === 0}
              aria-label="Conversación nueva"
              title="Conversación nueva"
            >
              <SquarePen className="size-4" aria-hidden />
            </button>
            <button type="button" className={iconButton} onClick={() => setOpen(false)} aria-label="Minimizar" title="Minimizar">
              <Minus className="size-4" aria-hidden />
            </button>
          </div>

          <div
            ref={list}
            role="log"
            aria-live="polite"
            aria-busy={sending}
            className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4"
            onScroll={(event) => {
              const element = event.currentTarget;
              pinned.current = element.scrollHeight - element.scrollTop - element.clientHeight < 60;
            }}
          >
            {!ready && !sending && !error ? <Working label="Abriendo la conversación" /> : null}
            {ready && !messages.length && !sending ? (
              <div className="space-y-3">
                <p className="text-sm text-ink-muted">
                  Buscá planes o creá, editá y borrá tus eventos escribiendo. También podés pegar la imagen de un flyer.
                </p>
                <div className="flex flex-col items-start gap-2">
                  {EXAMPLES.map((example) => (
                    <button
                      key={example}
                      type="button"
                      className="rounded-full border border-border px-3 py-1.5 text-left text-xs text-ink-muted hover:border-accent/40 hover:text-ink"
                      onClick={() => {
                        setText(example);
                        input.current?.focus();
                      }}
                    >
                      {example}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {messages.map((message) => (
              <AgentMessageView key={message.id} message={message} onResolve={(id, confirm) => void chat.resolveDelete(id, confirm)} />
            ))}
            {partial ? <AssistantText text={partial} /> : null}
            {sending && (activity || !partial) ? <Working label={activity ?? "Pensando"} /> : null}
            {error ? <p role="alert" className="text-sm text-red-300">{error}</p> : null}
          </div>
        </div>
      ) : null}

      <form
        className={cn("shrink-0 p-2", open && "border-t border-border pb-[calc(0.5rem+env(safe-area-inset-bottom))] sm:pb-2")}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {images.length ? (
          <ul className="flex gap-2 px-1 pb-2">
            {images.map((image) => (
              <li key={image.id} className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={image.preview} alt="Imagen adjunta" className={cn("size-14 rounded-lg object-cover", !image.url && "animate-pulse opacity-50")} />
                <button
                  type="button"
                  className="absolute -right-1.5 -top-1.5 rounded-full border border-border bg-surface p-0.5 text-ink"
                  onClick={() => setImages((current) => current.filter((item) => item.id !== image.id))}
                  aria-label="Quitar imagen"
                >
                  <X className="size-3" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex items-end gap-1">
          {open ? (
            <button
              type="button"
              className={iconButton}
              onClick={() => picker.current?.click()}
              disabled={images.length >= MAX_IMAGES}
              aria-label="Adjuntar una imagen"
            >
              <ImagePlus className="size-4" aria-hidden />
            </button>
          ) : (
            <AgentMark className="shrink-0" />
          )}
          <input
            ref={picker}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              void attach(files);
            }}
          />
          <textarea
            ref={input}
            rows={1}
            value={text}
            maxLength={8000}
            placeholder="Buscá o creá un evento"
            aria-label="Mensaje para el asistente"
            // 16 px en el celular: con menos, iOS hace zoom al enfocar.
            className="min-h-8 min-w-0 flex-1 resize-none bg-transparent px-2 py-1 text-base leading-6 text-ink placeholder:text-ink-faint focus:outline-none sm:text-sm sm:leading-6"
            onChange={(event) => {
              setText(event.target.value);
              if (event.target.value.trim()) setOpen(true);
            }}
            onPaste={(event) => {
              const file = imageFromClipboard(event.nativeEvent);
              if (!file) return;
              event.preventDefault();
              void attach([file]);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              void submit();
            }}
          />
          {sending ? (
            <button type="button" className={cn(iconButton, "bg-ink text-canvas hover:bg-white hover:text-canvas")} onClick={chat.stop} aria-label="Detener">
              <Square className="size-3 fill-current" aria-hidden />
            </button>
          ) : open || text.trim() ? (
            <button
              type="submit"
              className={cn(iconButton, "bg-agent text-white hover:bg-agent-hover hover:text-white")}
              disabled={!canSend}
              aria-label="Enviar"
            >
              <ArrowUp className="size-4" aria-hidden />
            </button>
          ) : (
            <button type="button" className={iconButton} onClick={() => setOpen(true)} aria-label="Abrir la conversación" title="Abrir la conversación">
              <ChevronUp className="size-4" aria-hidden />
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
