"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { clientApiDelete, clientApiPost } from "@/lib/api-client";
import { socialLoginUrl } from "@/lib/social-login";
import { track } from "@/lib/analytics";

type VenueFollowButtonProps = {
  slug: string;
  venueName: string;
  initialFollowing: boolean;
  initialCount: number;
  loggedIn: boolean;
};

export function VenueFollowButton({
  slug,
  venueName,
  initialFollowing,
  initialCount,
  loggedIn,
}: VenueFollowButtonProps) {
  const router = useRouter();
  const [following, setFollowing] = useState(initialFollowing);
  const [count, setCount] = useState(initialCount);
  const [busy, setBusy] = useState(false);

  async function toggle() {
    if (!loggedIn) {
      track("lugar", "pedir", "acceso", { valor: "seguir" });
      router.push(socialLoginUrl("venue", slug, venueName));
      return;
    }
    setBusy(true);
    try {
      const res = following
        ? await clientApiDelete<{ following: boolean; followersCount: number }>(`/venues/${slug}/follow`)
        : await clientApiPost<{ following: boolean; followersCount: number }>(`/venues/${slug}/follow`, {});
      track("lugar", following ? "dejar" : "seguir", "lugar");
      setFollowing(res.following);
      setCount(res.followersCount);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void toggle()}
      className={following ? "btn-secondary" : "btn-primary"}
    >
      {following ? "Siguiendo" : "Seguir lugar"}
      {count > 0 ? <span className="ml-1.5 text-xs opacity-75">· {count}</span> : null}
    </button>
  );
}
