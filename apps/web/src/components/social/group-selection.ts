import type { PlanGroup } from "@/lib/social";

export type GroupSelection = {
  groups: PlanGroup[];
  userId: string;
  contributions: { group_id: string; added_by: string; name?: string }[];
};

// Recalcular contra la última lectura del servidor: un refresh puede quitar
// una membresía o traer el aporte de otra persona mientras el diálogo sigue abierto.
export function groupSelection(
  { groups, contributions, userId }: GroupSelection,
  edits: Record<string, boolean>,
) {
  const existing = new Map(contributions.map((c) => [c.group_id, c]));
  const add: string[] = [];
  const remove: string[] = [];
  const destinations = groups.map((group) => {
    const contribution = existing.get(group.id);
    const locked = !!contribution && contribution.added_by !== userId && group.owner_id !== userId;
    const checked = locked || (edits[group.id] ?? !!contribution);
    if (checked && !contribution) add.push(group.id);
    if (!checked && contribution) remove.push(group.id);
    return { group, contribution, locked, checked };
  });
  return { destinations, add, remove };
}
