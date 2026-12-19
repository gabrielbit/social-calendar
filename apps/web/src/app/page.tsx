import { ConstellationLanding } from "@/components/home/ConstellationLanding";
import { SocialBoard } from "@/components/social/SocialBoard";
import { buildLivingGraph } from "@/lib/living-constellation";
import { getFeaturedTags } from "@/lib/queries";
import { getChanges, getSocialData } from "@/lib/social-queries";
import { createClient } from "@/lib/supabase/server";

type Props = { searchParams: Promise<{ muro?: string; fecha?: string }> };

export default async function HomePage({ searchParams }: Props) {
  const params = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && params.muro !== "1" && !params.fecha) {
    const [tags, social] = await Promise.all([getFeaturedTags(12), getSocialData()]);
    return <ConstellationLanding graph={buildLivingGraph(social.events, tags)} />;
  }

  const [data, changes] = await Promise.all([getSocialData(), getChanges()]);
  return <SocialBoard {...data} changes={changes} now={new Date().toISOString()} />;
}
