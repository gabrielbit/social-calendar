import { cn } from "@/lib/utils";

export function PlansLoading({ wide = false }: { wide?: boolean }) {
  return (
    <div role="status" className={cn("mx-auto w-full px-4 py-6 sm:px-6 sm:py-10", wide ? "max-w-5xl" : "max-w-2xl")}>
      <span className="sr-only">Cargando planes</span>
      <div className="animate-pulse motion-reduce:animate-none" aria-hidden>
        <div className="h-8 w-40 rounded-lg bg-surface" />
        <div className="my-5 h-9 w-full max-w-sm rounded-full bg-surface" />
        {[0, 1, 2].map((row) => (
          <div key={row} className="flex gap-3 border-b border-border py-4 last:border-none sm:gap-5">
            <div className="aspect-[4/5] w-32 shrink-0 rounded-2xl bg-surface sm:w-56" />
            <div className="flex-1 space-y-3 pt-1">
              <div className="h-3 w-1/3 rounded bg-surface" />
              <div className="h-5 w-4/5 rounded bg-surface" />
              <div className="h-3 w-1/2 rounded bg-surface" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
