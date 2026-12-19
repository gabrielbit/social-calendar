"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { LivingEdge, LivingGraph, LivingKind, LivingNode } from "@/lib/living-constellation";

type LivingConstellationProps = {
  graph: LivingGraph;
  fullBleed?: boolean;
  children?: ReactNode;
};

type Body = LivingNode & {
  x: number;
  y: number;
  vx: number;
  vy: number;
  baseAngle: number;
  baseDistX: number;
  baseDistY: number;
  orbitSpeed: number;
  phase: number;
  radius: number;
  period: number;
  offset: number;
  cycle: number;
  life: number;
  progress: number;
  trail: { x: number; y: number }[];
};

type Pulse = {
  edge: LivingEdge;
  t: number;
  speed: number;
  hue: number;
};

type Rect = { x0: number; y0: number; x1: number; y1: number };

const KIND_LABEL: Record<LivingKind, string> = {
  event: "Plan",
  promoter: "Persona",
  tag: "Tema",
  place: "Lugar",
};

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const MAX_FOCI = 3;
const FOCUS_EVERY = 2300;

function seed(value: string) {
  let result = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    result ^= value.charCodeAt(i);
    result = Math.imul(result, 16777619);
  }
  return (result >>> 0) / 4294967295;
}

function scatter(n: number) {
  const v = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return v - Math.floor(v);
}

function scaleFor(width: number, height: number) {
  return Math.max(0.9, Math.min(width, height) / 680);
}

function radiusFor(node: LivingNode) {
  if (node.kind === "event") return (node.persistence === "fixed" ? 6 : 5) * node.weight;
  if (node.kind === "promoter") return 4.6;
  if (node.kind === "place") return 4.0;
  return 3.2;
}

function ease(t: number) {
  return t * t * (3 - 2 * t);
}

// Un plan fugaz nace, cruza y se apaga; después queda invisible un rato y vuelve a nacer en otro lugar.
function lifeAt(body: Body, now: number) {
  const elapsed = now + body.offset;
  const cycle = Math.floor(elapsed / body.period);
  const t = (elapsed % body.period) / body.period;
  let life = 0;
  if (t < 0.14) life = ease(t / 0.14);
  else if (t < 0.56) life = 1;
  else if (t < 0.74) life = 1 - ease((t - 0.56) / 0.18);
  return { cycle, life, progress: Math.min(t / 0.74, 1) };
}

// Con texto encima, en pantallas anchas el cielo se corre a la derecha para dejar aire a la izquierda.
function centerFor(width: number, height: number, offset: boolean) {
  if (!offset) return { cx: width / 2, cy: height / 2 };
  if (width >= 1024) return { cx: width * 0.6, cy: height / 2 };
  return { cx: width / 2, cy: height * 0.7 };
}

function layout(graph: LivingGraph, width: number, height: number, offset: boolean): Body[] {
  const { cx, cy } = centerFor(width, height, offset);
  const stacked = offset && width < 1024;
  const minSide = stacked ? Math.min(width, height * 0.5) : Math.min(width, height);
  const rx = stacked ? width * 0.44 : Math.min(width * (offset ? 0.46 : 0.44), minSide * 0.72);
  const ry = stacked ? height * 0.24 : minSide * 0.41;
  const scale = scaleFor(width, height);

  const order: Record<LivingKind, number> = { event: 0, promoter: 1, place: 2, tag: 3 };
  const sorted = [...graph.nodes].sort((a, b) => order[a.kind] - order[b.kind]);

  return sorted.map((node, index) => {
    const t = (index + 0.6) / Math.max(sorted.length, 1);
    const spiral = Math.sqrt(t);
    const jitter = 0.84 + seed(`${node.id}-r`) * 0.3;
    const angle = index * GOLDEN_ANGLE + (seed(`${node.id}-a`) - 0.5) * 0.4;
    const baseDistX = rx * (0.16 + spiral * 0.84) * jitter;
    const baseDistY = ry * (0.16 + spiral * 0.84) * jitter;
    const fleeting = node.persistence === "fleeting";
    const dir = index % 2 === 0 ? 1 : -1;
    const period = 11000 + seed(`${node.id}-life`) * 11000;

    return {
      ...node,
      x: cx + Math.cos(angle) * baseDistX,
      y: cy + Math.sin(angle) * baseDistY,
      vx: 0,
      vy: 0,
      baseAngle: angle,
      baseDistX,
      baseDistY,
      orbitSpeed: fleeting
        ? dir * (0.000045 + seed(`${node.id}-o`) * 0.00004)
        : dir * (0.000004 + seed(`${node.id}-o`) * 0.000004),
      phase: seed(`${node.id}-p`) * Math.PI * 2,
      radius: radiusFor(node) * scale,
      period,
      offset: seed(`${node.id}-off`) * period,
      cycle: -1,
      life: fleeting ? 0 : 1,
      progress: 0,
      trail: [],
    };
  });
}

function nearest(bodies: Body[], x: number, y: number) {
  let best: Body | null = null;
  let bestDist = 32;
  for (const body of bodies) {
    if (body.life < 0.3) continue;
    const dist = Math.hypot(body.x - x, body.y - y);
    if (dist < Math.max(bestDist, body.radius + 18)) {
      best = body;
      bestDist = dist;
    }
  }
  return best;
}

function curveControl(a: Body, b: Body, cx: number, cy: number, bendSeed: number) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const outX = mx - cx;
  const outY = my - cy;
  const outLen = Math.hypot(outX, outY) || 1;
  const bend = Math.min(dist * 0.22, 68) * (0.75 + bendSeed * 0.5);
  return { x: mx + (outX / outLen) * bend, y: my + (outY / outLen) * bend };
}

function quadPoint(a: Body, ctrl: { x: number; y: number }, b: Body, t: number) {
  const inv = 1 - t;
  return {
    x: inv * inv * a.x + 2 * inv * t * ctrl.x + t * t * b.x,
    y: inv * inv * a.y + 2 * inv * t * ctrl.y + t * t * b.y,
  };
}

function drawFlare(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  length: number,
  thickness: number,
  hue: number,
  alpha: number,
  angle: number,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  for (let i = 0; i < 2; i += 1) {
    ctx.rotate(Math.PI / 2);
    const grad = ctx.createLinearGradient(-length, 0, length, 0);
    grad.addColorStop(0, `hsla(${hue}, 90%, 88%, 0)`);
    grad.addColorStop(0.5, `hsla(${hue}, 90%, 94%, ${alpha})`);
    grad.addColorStop(1, `hsla(${hue}, 90%, 88%, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, 0, length, thickness, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  body: Body,
  radius: number,
  alpha: number,
  isFocus: boolean,
  now: number,
  reduced: boolean,
) {
  const { x, y, hue, kind, phase, persistence } = body;
  const fixed = persistence === "fixed";
  const shimmer = reduced ? 1 : fixed ? 0.97 + 0.04 * Math.sin(now / 1400 + phase) : 0.82 + 0.26 * Math.sin(now / 260 + phase);
  const glowRadius = radius * (isFocus ? 7.4 : kind === "event" ? (fixed ? 5.6 : 4.6) : 4.2);

  const halo = ctx.createRadialGradient(x, y, 0, x, y, glowRadius);
  halo.addColorStop(0, `hsla(${hue}, 92%, 86%, ${0.45 * alpha * shimmer})`);
  halo.addColorStop(0.28, `hsla(${hue}, 82%, 72%, ${0.18 * alpha * shimmer})`);
  halo.addColorStop(0.65, `hsla(${hue}, 76%, 60%, ${0.05 * alpha})`);
  halo.addColorStop(1, `hsla(${hue}, 76%, 55%, 0)`);
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y, glowRadius, 0, Math.PI * 2);
  ctx.fill();

  if (kind === "event" || kind === "promoter" || isFocus) {
    // Los fijos tienen la cruz quieta, como una estrella de referencia; los fugaces la hacen girar.
    const flareLen = radius * (isFocus ? 4.8 : kind === "event" ? (fixed ? 3.6 : 2.6) : 2.3) * shimmer;
    const flareThick = Math.max(0.7, radius * 0.16);
    const spin = reduced || fixed ? phase * 0.2 : phase + now * 0.0004;
    drawFlare(ctx, x, y, flareLen, flareThick, hue, (isFocus ? 0.85 : 0.45) * alpha, spin);
    if (isFocus || (fixed && kind === "event")) {
      drawFlare(ctx, x, y, flareLen * 0.5, flareThick * 0.75, hue, (isFocus ? 0.45 : 0.22) * alpha, spin + Math.PI / 4);
    }
  } else {
    drawFlare(ctx, x, y, radius * 2.1 * shimmer, Math.max(0.5, radius * 0.13), hue, 0.32 * alpha, phase * 0.2);
  }

  const coreRadius = radius * (isFocus ? 1.55 : 1.25);
  const core = ctx.createRadialGradient(x, y, 0, x, y, coreRadius);
  core.addColorStop(0, `rgba(255, 253, 255, ${0.98 * alpha})`);
  core.addColorStop(0.45, `hsla(${hue}, 95%, 86%, ${0.82 * alpha})`);
  core.addColorStop(1, `hsla(${hue}, 85%, 72%, 0)`);
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(x, y, coreRadius, 0, Math.PI * 2);
  ctx.fill();
}

function shortLabel(label: string) {
  return label.length > 30 ? `${label.slice(0, 29)}…` : label;
}

function overlaps(rect: Rect, placed: Rect[]) {
  return placed.some((p) => rect.x0 < p.x1 && rect.x1 > p.x0 && rect.y0 < p.y1 && rect.y1 > p.y0);
}

export function LivingConstellation({ graph, fullBleed = false, children }: LivingConstellationProps) {
  const offset = Boolean(children);
  const router = useRouter();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const bodiesRef = useRef<Body[]>([]);
  const pulsesRef = useRef<Pulse[]>([]);
  const hoverRef = useRef<string | null>(null);
  const fociRef = useRef<string[]>([]);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);

  const neighbors = useMemo(() => {
    const map = new Map<string, Set<string>>();
    for (const node of graph.nodes) map.set(node.id, new Set());
    for (const edge of graph.edges) {
      map.get(edge.a)?.add(edge.b);
      map.get(edge.b)?.add(edge.a);
    }
    return map;
  }, [graph]);

  const fixedCount = graph.nodes.filter((n) => n.kind === "event" && n.persistence === "fixed").length;
  const fleetingCount = graph.nodes.filter((n) => n.kind === "event" && n.persistence === "fleeting").length;
  const active =
    graph.nodes.find((node) => node.id === (hoverId ?? focusId)) ??
    graph.nodes.find((node) => node.kind === "event") ??
    graph.nodes[0] ??
    null;

  useEffect(() => {
    hoverRef.current = hoverId;
  }, [hoverId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let frame = 0;
    let width = 0;
    let height = 0;
    let running = true;
    let lastPulse = 0;
    let lastFocus = -FOCUS_EVERY;
    let primary: string | null = null;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bodiesRef.current = layout(graph, width, height, offset);
    };

    const spawnPulse = (byId: Map<string, Body>) => {
      if (graph.edges.length === 0) return;
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const edge = graph.edges[Math.floor(Math.random() * graph.edges.length)]!;
        const a = byId.get(edge.a);
        const b = byId.get(edge.b);
        if (!a || !b || a.life < 0.6 || b.life < 0.6) continue;
        pulsesRef.current.push({ edge, t: 0, speed: 0.006 + Math.random() * 0.01, hue: a.hue });
        if (pulsesRef.current.length > 34) pulsesRef.current.shift();
        return;
      }
    };

    const rotateFoci = (bodies: Body[]) => {
      const current = fociRef.current.filter((id) => (bodies.find((b) => b.id === id)?.life ?? 0) > 0.25);
      const candidates = bodies.filter((b) => b.kind === "event" && b.life > 0.9 && !current.includes(b.id));
      if (candidates.length > 0) {
        const lastWasFixed = bodies.find((b) => b.id === current[current.length - 1])?.persistence === "fixed";
        const preferred = candidates.filter((b) => (b.persistence === "fixed") !== lastWasFixed);
        const pool = preferred.length > 0 ? preferred : candidates;
        current.push(pool[Math.floor(Math.random() * pool.length)]!.id);
      }
      while (current.length > MAX_FOCI) current.shift();
      fociRef.current = current;
      const next = current[current.length - 1] ?? null;
      if (next !== primary) {
        primary = next;
        setFocusId(next);
      }
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);

    const tick = (now: number) => {
      if (!running) return;
      const bodies = bodiesRef.current;
      const byId = new Map(bodies.map((body) => [body.id, body]));
      const { cx, cy } = centerFor(width, height, offset);

      for (const body of bodies) {
        if (body.persistence === "fixed" || reduced) {
          body.life = 1;
          continue;
        }
        const state = lifeAt(body, now);
        if (state.cycle !== body.cycle) {
          // Renace en otra parte del cielo.
          if (body.cycle !== -1) body.baseAngle += (seed(`${body.id}-${state.cycle}`) - 0.5) * 2.4;
          body.cycle = state.cycle;
          body.trail = [];
        }
        body.life = state.life;
        body.progress = state.progress;
      }

      if (now - lastFocus > FOCUS_EVERY) {
        rotateFoci(bodies);
        lastFocus = now;
      }

      const hover = hoverRef.current;
      const foci = hover ? [...fociRef.current, hover] : fociRef.current;
      const focusSet = new Set(foci);
      const lit = new Set<string>();
      for (const id of foci) {
        lit.add(id);
        for (const n of neighbors.get(id) ?? []) lit.add(n);
      }

      if (!reduced) {
        for (const body of bodies) {
          const fleeting = body.persistence === "fleeting";
          const angle = body.baseAngle + now * body.orbitSpeed;
          const reach = fleeting ? 0.78 + body.progress * 0.4 : 1;
          const targetX = cx + Math.cos(angle) * body.baseDistX * reach + Math.cos(now / 1900 + body.phase) * 7;
          const targetY = cy + Math.sin(angle) * body.baseDistY * reach + Math.sin(now / 2100 + body.phase) * 7;
          if (fleeting && body.life < 0.02) {
            body.x = targetX;
            body.y = targetY;
            body.vx = 0;
            body.vy = 0;
            continue;
          }
          body.vx += (targetX - body.x) * 0.022;
          body.vy += (targetY - body.y) * 0.022;
        }

        for (let i = 0; i < bodies.length; i += 1) {
          const a = bodies[i]!;
          if (a.life < 0.05) continue;
          for (let j = i + 1; j < bodies.length; j += 1) {
            const b = bodies[j]!;
            if (b.life < 0.05) continue;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const dist = Math.hypot(dx, dy) || 1;
            const min = a.radius + b.radius + 34;
            if (dist < min) {
              const push = ((min - dist) / dist) * 0.04;
              a.vx -= dx * push;
              a.vy -= dy * push;
              b.vx += dx * push;
              b.vy += dy * push;
            }
          }
        }

        for (const body of bodies) {
          body.vx *= 0.85;
          body.vy *= 0.85;
          body.x += body.vx;
          body.y += body.vy;
          if (body.persistence === "fleeting" && body.life > 0.02) {
            body.trail.push({ x: body.x, y: body.y });
            if (body.trail.length > 22) body.trail.shift();
          }
        }

        if (now - lastPulse > 150) {
          spawnPulse(byId);
          lastPulse = now;
        }
        for (const pulse of pulsesRef.current) pulse.t += pulse.speed;
        pulsesRef.current = pulsesRef.current.filter((pulse) => pulse.t < 1);
      }

      const scale = scaleFor(width, height);
      ctx.clearRect(0, 0, width, height);

      const driftX = reduced ? 0 : Math.cos(now / 7000) * 24;
      const driftY = reduced ? 0 : Math.sin(now / 8000) * 18;
      const neb1 = ctx.createRadialGradient(cx + driftX, cy * 0.94 + driftY, 10, cx, cy, Math.max(width, height) * 0.56);
      neb1.addColorStop(0, "rgba(155, 135, 245, 0.16)");
      neb1.addColorStop(0.4, "rgba(96, 62, 165, 0.08)");
      neb1.addColorStop(1, "rgba(12, 10, 22, 0)");
      ctx.fillStyle = neb1;
      ctx.fillRect(0, 0, width, height);

      const neb2 = ctx.createRadialGradient(
        cx - width * 0.18 - driftX * 0.6,
        cy + height * 0.12,
        10,
        cx - width * 0.15,
        cy + height * 0.1,
        Math.min(width, height) * 0.48,
      );
      neb2.addColorStop(0, "rgba(232, 90, 168, 0.09)");
      neb2.addColorStop(0.55, "rgba(120, 60, 150, 0.03)");
      neb2.addColorStop(1, "rgba(12, 10, 22, 0)");
      ctx.fillStyle = neb2;
      ctx.fillRect(0, 0, width, height);

      const neb3 = ctx.createRadialGradient(
        cx + width * 0.22 + driftY,
        cy - height * 0.16,
        10,
        cx + width * 0.2,
        cy - height * 0.14,
        Math.min(width, height) * 0.42,
      );
      neb3.addColorStop(0, "rgba(90, 200, 220, 0.06)");
      neb3.addColorStop(1, "rgba(12, 10, 22, 0)");
      ctx.fillStyle = neb3;
      ctx.fillRect(0, 0, width, height);

      const dustCount = Math.round(170 * scale);
      for (let i = 0; i < dustCount; i += 1) {
        const dx = scatter(i * 3 + 1) * width;
        const dy = scatter(i * 3 + 2) * height;
        const size = (0.5 + scatter(i * 3 + 3) * 1.2) * scale;
        const twinkle = reduced ? 0.35 : 0.1 + 0.5 * (0.5 + 0.5 * Math.sin(now / (550 + (i % 7) * 140) + i));
        ctx.fillStyle = `rgba(244, 242, 255, ${twinkle})`;
        ctx.beginPath();
        ctx.arc(dx, dy, size, 0, Math.PI * 2);
        ctx.fill();
      }

      for (const edge of graph.edges) {
        const a = byId.get(edge.a);
        const b = byId.get(edge.b);
        if (!a || !b) continue;
        const presence = Math.min(a.life, b.life);
        if (presence < 0.02) continue;
        const activeEdge = lit.has(edge.a) && lit.has(edge.b) && (focusSet.has(edge.a) || focusSet.has(edge.b));
        const ctrl = curveControl(a, b, cx, cy, seed(`${edge.a}-${edge.b}`));

        const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
        if (activeEdge) {
          grad.addColorStop(0, `hsla(${a.hue}, 85%, 82%, ${0.46 * presence})`);
          grad.addColorStop(0.5, `rgba(218, 208, 255, ${0.52 * presence})`);
          grad.addColorStop(1, `hsla(${b.hue}, 85%, 82%, ${0.46 * presence})`);
        } else {
          grad.addColorStop(0, `rgba(155, 135, 245, ${0.05 * presence})`);
          grad.addColorStop(0.5, `rgba(155, 135, 245, ${0.15 * presence})`);
          grad.addColorStop(1, `rgba(155, 135, 245, ${0.05 * presence})`);
        }

        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.quadraticCurveTo(ctrl.x, ctrl.y, b.x, b.y);
        ctx.strokeStyle = grad;
        ctx.lineWidth = (activeEdge ? 1.35 : 0.8) * scale;
        ctx.stroke();
      }

      ctx.save();
      ctx.globalCompositeOperation = "lighter";

      // Estela de los fugaces: el rastro de algo que está pasando.
      for (const body of bodies) {
        if (body.persistence !== "fleeting" || body.trail.length < 2 || body.life < 0.02) continue;
        for (let i = 1; i < body.trail.length; i += 1) {
          const p0 = body.trail[i - 1]!;
          const p1 = body.trail[i]!;
          const k = i / body.trail.length;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(p1.x, p1.y);
          ctx.strokeStyle = `hsla(${body.hue}, 90%, 80%, ${0.32 * k * body.life})`;
          ctx.lineWidth = body.radius * 0.7 * k;
          ctx.lineCap = "round";
          ctx.stroke();
        }
      }

      for (const pulse of pulsesRef.current) {
        const a = byId.get(pulse.edge.a);
        const b = byId.get(pulse.edge.b);
        if (!a || !b) continue;
        const ctrl = curveControl(a, b, cx, cy, seed(`${pulse.edge.a}-${pulse.edge.b}`));
        const pt = quadPoint(a, ctrl, b, pulse.t);
        const fade = Math.sin(pulse.t * Math.PI) * Math.min(a.life, b.life);
        const r = 4.2 * scale;
        const glow = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, r);
        glow.addColorStop(0, `rgba(255, 253, 255, ${0.85 * fade})`);
        glow.addColorStop(0.45, `hsla(${pulse.hue}, 90%, 78%, ${0.4 * fade})`);
        glow.addColorStop(1, `hsla(${pulse.hue}, 90%, 78%, 0)`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        ctx.fill();
      }

      for (const body of bodies) {
        if (body.life < 0.02) continue;
        const isFocus = focusSet.has(body.id);
        const isLit = lit.has(body.id);
        const breath = reduced ? 1 : 1 + Math.sin(now / 620 + body.phase) * 0.08;
        const birth = body.persistence === "fleeting" ? 0.6 + 0.4 * body.life : 1;
        const radius = body.radius * breath * birth * (isFocus ? 1.35 : 1);
        const base = isFocus ? 1 : isLit ? 0.95 : body.persistence === "fixed" ? 0.72 : 0.68;
        drawStar(ctx, body, radius, base * body.life, isFocus, now, reduced);
      }
      ctx.restore();

      // Etiquetas por prioridad, sin pisarse: muchas a la vez, pero legibles.
      const rank = (b: Body) => {
        if (b.id === hover) return 0;
        if (focusSet.has(b.id)) return 1;
        if (lit.has(b.id)) return 2;
        if (b.kind === "event") return b.persistence === "fixed" ? 3 : 4;
        if (b.kind === "promoter") return 5;
        if (b.kind === "place") return 6;
        return 7;
      };
      const ordered = bodies.filter((b) => b.life > 0.3).sort((a, b) => rank(a) - rank(b));
      const placed: Rect[] = [];
      for (const body of ordered) {
        const r = rank(body);
        const strong = r <= 1;
        const alpha =
          (r === 0 || r === 1 ? 0.96 : r === 2 ? 0.8 : r === 3 ? 0.55 : r === 4 ? 0.5 : r === 5 ? 0.46 : 0.36) *
          body.life;
        if (alpha < 0.12) continue;
        const size = (strong ? 13.5 : r <= 2 ? 12 : 11) * scale;
        ctx.font = `${strong ? 600 : r <= 2 ? 500 : 400} ${Math.round(size)}px var(--font-sans), sans-serif`;
        const text = shortLabel(body.label);
        const textWidth = ctx.measureText(text).width;
        const right = body.x > width * 0.62;
        const gap = body.radius + 12 * scale;
        const x0 = right ? body.x - gap - textWidth : body.x + gap;
        const rect = { x0: x0 - 4, y0: body.y - size * 0.8, x1: x0 + textWidth + 4, y1: body.y + size * 0.5 };
        if (rect.x0 < 4 || rect.x1 > width - 4) continue;
        if (!strong && overlaps(rect, placed)) continue;
        placed.push(rect);
        ctx.textAlign = "left";
        ctx.fillStyle =
          body.kind === "event" && body.persistence === "fleeting" && !strong
            ? `hsla(${body.hue}, 80%, 90%, ${alpha})`
            : `rgba(244, 242, 255, ${alpha})`;
        ctx.fillText(text, x0, body.y + 4 * scale);
      }

      frame = window.requestAnimationFrame(tick);
    };

    frame = window.requestAnimationFrame(tick);

    const onPointer = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const hit = nearest(bodiesRef.current, event.clientX - rect.left, event.clientY - rect.top);
      const next = hit?.id ?? null;
      if (next !== hoverRef.current) setHoverId(next);
      canvas.style.cursor = hit ? "pointer" : "default";
    };

    const onLeave = () => {
      setHoverId(null);
      canvas.style.cursor = "default";
    };

    const onClick = (event: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      const hit = nearest(bodiesRef.current, event.clientX - rect.left, event.clientY - rect.top);
      if (hit) router.push(hit.href);
    };

    canvas.addEventListener("pointermove", onPointer);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("click", onClick);

    return () => {
      running = false;
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener("pointermove", onPointer);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("click", onClick);
    };
  }, [graph, neighbors, router, offset]);

  if (graph.nodes.length === 0) {
    return (
      <div className="flex min-h-[28rem] items-center justify-center rounded-2xl border border-border text-ink-muted">
        Todavía no hay planes para armar la constelación.
      </div>
    );
  }

  return (
    <div
      className={
        fullBleed
          ? "relative overflow-hidden bg-canvas"
          : "relative overflow-hidden rounded-[1.75rem] border border-border bg-canvas"
      }
    >
      <div
        ref={wrapRef}
        className={
          fullBleed
            ? "relative h-[calc(100dvh-3.5rem-env(safe-area-inset-top))] min-h-[36rem] w-full"
            : "relative h-[min(86vh,54rem)] w-full"
        }
      >
        <canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden />
      </div>

      {children ? (
        <>
          <div
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(12,10,22,0.92)_0%,rgba(12,10,22,0.7)_36%,transparent_50%)] lg:bg-[linear-gradient(90deg,rgba(12,10,22,0.9)_0%,rgba(12,10,22,0.6)_26%,transparent_46%)]"
            aria-hidden
          />
          <div className="pointer-events-none absolute inset-0 flex items-start lg:items-center">
            <div className="pointer-events-auto w-full max-w-xl px-5 pt-8 sm:px-8 sm:pt-12 lg:pl-14 lg:pt-0 xl:pl-20">
              {children}
            </div>
          </div>
        </>
      ) : null}

      <div
        className={
          children
            ? "pointer-events-none absolute right-5 top-5 hidden flex-col gap-1.5 text-[11px] text-ink-muted sm:right-7 sm:top-6 lg:flex"
            : "pointer-events-none absolute left-5 top-5 flex flex-col gap-1.5 text-[11px] text-ink-muted sm:left-7 sm:top-6"
        }
      >
        <span className="flex items-center gap-2">
          <span className="size-2.5 rounded-full bg-[radial-gradient(circle,#fff_0%,rgba(181,166,255,0.8)_45%,transparent_75%)]" />
          {fixedCount} fijos · se repiten
        </span>
        <span className="flex items-center gap-2">
          <span className="size-2.5 rounded-full bg-[radial-gradient(circle,#fff_0%,rgba(240,112,184,0.8)_45%,transparent_75%)] motion-safe:animate-pulse" />
          {fleetingCount} fugaces · pasan una vez
        </span>
      </div>

      {active ? (
        <div
          className={
            children
              ? "pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-canvas via-canvas/80 to-transparent px-5 pb-5 pt-16 sm:px-8 lg:left-auto lg:w-[34rem] lg:bg-none lg:pr-10 lg:text-right [&>p]:lg:ml-auto"
              : "pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-canvas via-canvas/80 to-transparent px-5 pb-5 pt-16 sm:px-7"
          }
        >
          <p className="text-[11px] uppercase tracking-[0.18em] text-accent">
            {KIND_LABEL[active.kind]}
            {active.kind === "event" ? (active.persistence === "fixed" ? " · se repite" : " · pasa una vez") : ""}
          </p>
          <p className="mt-1 max-w-xl text-lg font-semibold text-ink sm:text-xl">{active.label}</p>
          <p className="mt-1 max-w-xl text-sm text-ink-muted">{active.detail}</p>
        </div>
      ) : null}

      <ul className="sr-only">
        {graph.nodes.map((node) => (
          <li key={node.id}>
            <Link href={node.href}>
              {KIND_LABEL[node.kind]}: {node.label}. {node.detail}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
