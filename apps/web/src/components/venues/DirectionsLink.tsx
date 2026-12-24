"use client";

import { useState, type MouseEvent, type ReactNode } from "react";
import { Check, Copy, Map, MapPin, Navigation, Smartphone } from "lucide-react";
import { buildMapLinks, type MapPlace } from "@agenda/domain";
import { Modal } from "@/components/layout/Modal";
import { track, type AnalyticsOrigin, type AnalyticsParams } from "@/lib/analytics";
import { mapDevice, type MapDevice } from "@/lib/map-device";
import { cn } from "@/lib/utils";

type DirectionsLinkProps = {
  place: MapPlace;
  origen: AnalyticsOrigin;
  params?: AnalyticsParams;
  className?: string;
  children?: ReactNode;
};

/** En la computadora abre Google Maps. En el celular pregunta con qué app ir. */
export function DirectionsLink({ place, origen, params, className, children }: DirectionsLinkProps) {
  const [device, setDevice] = useState<MapDevice | null>(null);
  const [copied, setCopied] = useState(false);
  const links = buildMapLinks(place);
  if (!links) return <>{children}</>;

  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    event.stopPropagation();
    const touch = window.matchMedia("(pointer: coarse)").matches;
    if (!touch) {
      track(origen, "abrir", "mapa", { ...params, valor: "google" });
      return;
    }
    event.preventDefault();
    setCopied(false);
    setDevice(mapDevice(navigator.userAgent, navigator.maxTouchPoints));
  }

  async function copyAddress(address: string) {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      track(origen, "copiar", "direccion", params);
    } catch {
      setCopied(false);
    }
  }

  const options = [
    { id: "google", label: "Google Maps", href: links.google, icon: MapPin, show: true },
    { id: "waze", label: "Waze", href: links.waze, icon: Navigation, show: true },
    { id: "apple", label: "Mapas de Apple", href: links.apple, icon: Map, show: device === "ios" },
    { id: "otra", label: "Otra app del teléfono", href: links.geo, icon: Smartphone, show: device === "android" },
  ].filter((option) => option.show);
  const itemClass =
    "flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-[15px] text-ink hover:bg-accent-soft";

  return (
    <>
      <a
        href={links.google}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(className)}
        onClick={handleClick}
      >
        {children ?? "Cómo llegar"}
      </a>
      {device ? (
        <Modal title="Cómo llegar" description={links.address} onClose={() => setDevice(null)} sheet>
          <ul className="px-2 pb-3">
            {options.map(({ id, label, href, icon: Icon }) => (
              <li key={id}>
                <a
                  href={href}
                  target={id === "otra" ? undefined : "_blank"}
                  rel="noopener noreferrer"
                  className={itemClass}
                  onClick={() => {
                    track(origen, "abrir", "mapa", { ...params, valor: id });
                    setDevice(null);
                  }}
                >
                  <Icon className="size-5 shrink-0 text-accent" aria-hidden />
                  {label}
                </a>
              </li>
            ))}
            <li>
              <button type="button" className={itemClass} onClick={() => void copyAddress(links.address)}>
                {copied ? (
                  <Check className="size-5 shrink-0 text-accent" aria-hidden />
                ) : (
                  <Copy className="size-5 shrink-0 text-accent" aria-hidden />
                )}
                <span aria-live="polite">{copied ? "Dirección copiada" : "Copiar dirección"}</span>
              </button>
            </li>
          </ul>
        </Modal>
      ) : null}
    </>
  );
}
