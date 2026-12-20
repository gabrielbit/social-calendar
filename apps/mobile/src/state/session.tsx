import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { config, isConfigured } from "@/lib/config";
import { loadAudience, setDemoMode, usingDemo } from "@/lib/queries";
import { getSupabase } from "@/lib/supabase";
import type { Audience } from "@/lib/types";

type SessionState = {
  ready: boolean;
  configured: boolean;
  demo: boolean;
  session: Session | null;
  audience: Audience;
  refresh: () => Promise<void>;
  enterDemo: () => void;
};

const emptyAudience: Audience = { id: null, name: "", slug: "", private: false, groups: [], follows: [], pending: [] };

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const configured = isConfigured();
  const [ready, setReady] = useState(!configured || config.demo);
  const [demo, setDemo] = useState(() => {
    if (config.demo) setDemoMode(true);
    return config.demo;
  });
  const [session, setSession] = useState<Session | null>(null);
  const [audience, setAudience] = useState<Audience>(emptyAudience);

  async function refresh() {
    if (!configured && !usingDemo) {
      setAudience(emptyAudience);
      return;
    }
    setAudience(await loadAudience());
  }

  useEffect(() => {
    if (!configured) return;
    const supabase = getSupabase();
    let active = true;
    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session);
      try {
        setAudience(await loadAudience());
      } catch {
        setAudience(emptyAudience);
      }
      if (active) setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      void loadAudience()
        .then((value) => active && setAudience(value))
        .catch(() => undefined);
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [configured]);

  const value = useMemo<SessionState>(
    () => ({
      ready,
      configured,
      demo,
      session,
      audience,
      refresh,
      enterDemo: () => {
        setDemoMode(true);
        setDemo(true);
        setReady(true);
        void loadAudience().then(setAudience);
      },
    }),
    [ready, configured, demo, session, audience],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error("SessionProvider missing");
  return value;
}
