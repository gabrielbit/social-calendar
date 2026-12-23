import { SocialBoard } from "@/components/social/SocialBoard";
import { getChanges, getSocialData } from "@/lib/social-queries";

export const metadata = { title: "Lo último" };

export default async function HomePage() {
  const [data, changes] = await Promise.all([getSocialData(), getChanges()]);
  return <SocialBoard {...data} changes={changes} now={new Date().toISOString()} />;
}
