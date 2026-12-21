import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { DM_Sans } from "next/font/google";
import { AnalyticsPageViews } from "@/components/analytics/AnalyticsPageViews";
import { GoogleTagManager, GoogleTagManagerNoScript } from "@/components/analytics/GoogleTagManager";
import { Nav } from "@/components/layout/Nav";
import { SectionMemory } from "@/components/layout/SectionMemory";
import { SiteFooter } from "@/components/layout/SiteFooter";
import "./globals.css";

const sans = DM_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const APP_DESCRIPTION =
  "Descubrí planes que comparte la gente. Guardá los tuyos y armá agendas con tus grupos.";

export const metadata: Metadata = {
  title: {
    default: "Agenda Comunidad",
    template: "%s · Agenda Comunidad",
  },
  description: APP_DESCRIPTION,
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"),
  applicationName: "Agenda Comunidad",
  openGraph: {
    title: "Agenda Comunidad",
    description: APP_DESCRIPTION,
    type: "website",
    locale: "es_AR",
    siteName: "Agenda Comunidad",
  },
  twitter: {
    card: "summary_large_image",
    title: "Agenda Comunidad",
    description: APP_DESCRIPTION,
  },
};

export const viewport: Viewport = {
  themeColor: "#0C0A16",
};

export default function RootLayout({
  children,
  modal,
}: {
  children: React.ReactNode;
  modal: React.ReactNode;
}) {
  return (
    <html lang="es" className={sans.variable}>
      <body className="min-h-dvh bg-canvas font-sans">
        <GoogleTagManagerNoScript />
        <GoogleTagManager />
        <div
          className="pointer-events-none fixed inset-x-0 top-0 z-0 h-64 bg-[radial-gradient(ellipse_at_top,rgba(155,135,245,0.2),transparent_70%)]"
          aria-hidden
        />
        <Suspense><SectionMemory /></Suspense>
        <Suspense><AnalyticsPageViews /></Suspense>
        <Nav />
        <main className="relative pt-[calc(3.5rem+env(safe-area-inset-top))]">{children}</main>
        {modal}
        <SiteFooter />
      </body>
    </html>
  );
}
