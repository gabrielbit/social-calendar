"use client";

import { useEffect } from "react";
import { markChangesSeen } from "@/lib/notifications";
import type { PlanChange } from "@/lib/social";

export function MarkNotificationsSeen({ userId, changes }: { userId: string; changes: PlanChange[] }) {
  useEffect(() => {
    markChangesSeen(userId, changes);
  }, [userId, changes]);
  return null;
}
