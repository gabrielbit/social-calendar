"use client";

import Image from "next/image";
import Link from "next/link";
import { FollowButton } from "@/components/agenda/FollowButton";
import { profileMediaUrl } from "@/lib/profile-media";
import type { GroupMember } from "@/lib/group";

type GroupMembersProps = {
  members: GroupMember[];
  loggedIn?: boolean;
};

export function GroupMembers({ members, loggedIn = true }: GroupMembersProps) {
  if (!members.length) {
    return <p className="text-sm text-ink-muted">Todavía no hay integrantes para mostrar.</p>;
  }

  return (
    <ul className="divide-y divide-border">
      {members.map((member) => {
        const name = member.display_name ?? "Perfil no disponible";
        const href = member.slug ? `/a/${member.slug}` : null;
        return (
          <li key={member.user_id} className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div className="flex min-w-0 items-center gap-3">
              {member.avatar_url ? (
                <div className="relative size-11 shrink-0 overflow-hidden rounded-2xl">
                  <Image
                    src={profileMediaUrl(member.avatar_url, 160)}
                    alt=""
                    fill
                    unoptimized
                    className="object-cover"
                    sizes="44px"
                  />
                </div>
              ) : (
                <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-surface text-sm text-accent">
                  {name.charAt(0)}
                </div>
              )}
              <div className="min-w-0">
                {href ? (
                  <Link href={href} className="font-medium hover:text-accent">
                    {name}
                    {member.is_me ? " (vos)" : ""}
                  </Link>
                ) : (
                  <p className="font-medium">
                    {name}
                    {member.is_me ? " (vos)" : ""}
                  </p>
                )}
                <p className="text-sm text-ink-muted">
                  {member.slug ? `@${member.slug}` : "Sin usuario público"}
                  {member.is_admin ? " · Administra" : ""}
                  {member.is_private ? " · Perfil privado" : ""}
                </p>
              </div>
            </div>
            {!member.is_me && member.slug ? (
              <FollowButton
                profileId={member.user_id}
                agendaSlug={member.slug}
                displayName={name}
                isPrivate={member.is_private}
                initialFollowing={member.following}
                initialPending={member.pending}
                loggedIn={loggedIn}
                origen="grupo"
              />
            ) : href && member.is_me ? (
              <Link href={href} className="btn-secondary">
                Ver mi perfil
              </Link>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
