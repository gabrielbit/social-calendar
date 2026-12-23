import { useEffect, useState } from "react";
import { PlanForm, readGuestDraft, type PlanDraft } from "@/components/plan-form";
import { Loading } from "@/components/ui";

export default function PublishScreen() {
  const [draft, setDraft] = useState<PlanDraft | null | undefined>(undefined);
  useEffect(() => {
    void readGuestDraft().then((value) => setDraft(value));
  }, []);
  if (draft === undefined) return <Loading />;
  return <PlanForm initial={draft ?? undefined} />;
}
