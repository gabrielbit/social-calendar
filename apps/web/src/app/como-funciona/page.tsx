import { ConstellationLanding } from "@/components/home/ConstellationLanding";
import { buildLivingGraph } from "@/lib/living-constellation";
import { getFeaturedTags } from "@/lib/queries";
import { getSocialData } from "@/lib/social-queries";

export const metadata = {
  title: "Cómo funciona",
  description: "Descubrí planes cerca tuyo, seguí a tu gente y publicá lo que hacés.",
};

export default async function ComoFuncionaPage() {
  const [tags, social] = await Promise.all([getFeaturedTags(12), getSocialData()]);
  return <ConstellationLanding graph={buildLivingGraph(social.events, tags)} />;
}
