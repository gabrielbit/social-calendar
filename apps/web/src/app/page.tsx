import { SocialBoard } from "@/components/social/SocialBoard";
import { getSocialData } from "@/lib/social-queries";

export const metadata = { title: "Lo último" };

export default async function HomePage() {
  const data = await getSocialData();
  return <SocialBoard {...data} now={new Date().toISOString()} />;
}
