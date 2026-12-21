"use client";

import Link from "next/link";
import type { ComponentProps } from "react";
import { track, type AnalyticsOrigin, type AnalyticsParams } from "@/lib/analytics";

type TrackLinkProps = ComponentProps<typeof Link> & {
  origen: AnalyticsOrigin;
  accion: string;
  objeto: string;
  params?: AnalyticsParams;
};

export function TrackLink({ origen, accion, objeto, params, onClick, ...props }: TrackLinkProps) {
  return (
    <Link
      {...props}
      onClick={(event) => {
        track(origen, accion, objeto, params);
        onClick?.(event);
      }}
    />
  );
}
