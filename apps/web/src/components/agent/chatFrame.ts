import { useEffect, useState, type PointerEvent as ReactPointerEvent } from "react";

// Portado de Manager App: recuadro que la persona mueve y estira, recordado en el navegador.
const STORAGE_KEY = "agent-chat-frame";
const MARGIN = 8;
const MIN_W = 320;
const MIN_H = 360;

export type ChatFrame = { x: number; y: number; w: number; h: number };
export type Edge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

/** El header es fijo y va por encima: el asa del chat no puede quedar debajo. */
function topLimit(): number {
  const bottom = document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
  return (bottom > 0 ? Math.round(bottom) : 56) + MARGIN;
}

function clamp(frame: ChatFrame): ChatFrame {
  const top = topLimit();
  const height = Math.max(160, window.innerHeight - top - MARGIN);
  const w = Math.min(Math.max(frame.w, MIN_W), Math.max(MIN_W, window.innerWidth - MARGIN * 2));
  const h = Math.min(Math.max(frame.h, Math.min(MIN_H, height)), height);
  return {
    x: Math.min(Math.max(frame.x, MARGIN), Math.max(MARGIN, window.innerWidth - w - MARGIN)),
    y: Math.min(Math.max(frame.y, top), Math.max(top, window.innerHeight - h - MARGIN)),
    w,
    h,
  };
}

function readFrame(): ChatFrame {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as ChatFrame | null;
    if (saved && [saved.x, saved.y, saved.w, saved.h].every(Number.isFinite)) return clamp(saved);
  } catch {
    // Sin almacenamiento se usa la posición inicial.
  }
  return clamp({ x: window.innerWidth, y: window.innerHeight, w: 400, h: 560 });
}

function drag(event: ReactPointerEvent<HTMLElement>, onMove: (dx: number, dy: number) => void) {
  event.preventDefault();
  const { clientX, clientY } = event;
  const move = (pointer: PointerEvent) => onMove(pointer.clientX - clientX, pointer.clientY - clientY);
  const stop = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", stop);
    window.removeEventListener("pointercancel", stop);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", stop);
  window.addEventListener("pointercancel", stop);
}

/** null mientras está cerrado o en el celular, donde ocupa la parte de abajo. */
export function useChatFrame(open: boolean) {
  const [frame, setFrame] = useState<ChatFrame | null>(null);

  useEffect(() => {
    if (!open) return;
    const wide = window.matchMedia("(min-width: 640px)");
    const fit = () => setFrame((current) => (wide.matches ? (current ? clamp(current) : readFrame()) : null));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [open]);

  useEffect(() => {
    if (!frame) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(frame));
    } catch {
      // No poder recordarlo no impide usarlo.
    }
  }, [frame]);

  function moveFrom(event: ReactPointerEvent<HTMLElement>) {
    if (!frame || (event.target as HTMLElement).closest("button, a")) return;
    drag(event, (dx, dy) => setFrame(clamp({ ...frame, x: frame.x + dx, y: frame.y + dy })));
  }

  function resizeFrom(edge: Edge, event: ReactPointerEvent<HTMLElement>) {
    if (!frame) return;
    drag(event, (dx, dy) => {
      let { x, y, w, h } = frame;
      if (edge.includes("e")) w += dx;
      if (edge.includes("s")) h += dy;
      if (edge.includes("w")) {
        w = Math.max(MIN_W, w - dx);
        x = frame.x + frame.w - w;
      }
      if (edge.includes("n")) {
        h = Math.max(MIN_H, h - dy);
        y = frame.y + frame.h - h;
      }
      setFrame(clamp({ x, y, w, h }));
    });
  }

  return { frame, moveFrom, resizeFrom };
}

/** Alto que tapa el teclado del celular: los elementos fijos no se corren solos. */
export function useKeyboardInset(active: boolean): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!active || !viewport) return;
    const update = () => setInset(Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)));
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      setInset(0);
    };
  }, [active]);
  return inset;
}
