import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { loadChanges, loadSocial } from "@/lib/queries";
import type { PlanChange, SocialData } from "@/lib/types";
import { useSession } from "./session";

type PlansState = {
  data: SocialData | null;
  changes: PlanChange[];
  error: string | null;
  loading: boolean;
  reload: () => Promise<void>;
};

const PlansContext = createContext<PlansState | null>(null);

export function PlansProvider({ children }: { children: ReactNode }) {
  const { ready, audience, demo, configured } = useSession();
  const [data, setData] = useState<SocialData | null>(null);
  const [changes, setChanges] = useState<PlanChange[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    if (!configured && !demo) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [social, nextChanges] = await Promise.all([loadSocial({ includePast: true }), loadChanges()]);
      setData(social);
      setChanges(nextChanges);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No pudimos cargar los planes.");
    } finally {
      setLoading(false);
    }
  }, [configured, demo]);

  useEffect(() => {
    if (!ready) return;
    void reload();
  }, [ready, audience.id, reload]);

  const value = useMemo(() => ({ data, changes, error, loading, reload }), [data, changes, error, loading, reload]);
  return <PlansContext.Provider value={value}>{children}</PlansContext.Provider>;
}

export function usePlans() {
  const value = useContext(PlansContext);
  if (!value) throw new Error("PlansProvider missing");
  return value;
}
