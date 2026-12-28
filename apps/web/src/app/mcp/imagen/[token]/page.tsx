import { Container } from "@/components/layout/Container";
import { McpImageUpload } from "@/components/mcp/McpImageUpload";

export const metadata = {
  title: "Subir imagen del plan",
};

export default async function McpImageUploadPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <Container className="flex min-h-[calc(100dvh-10rem)] items-center py-10">
      <McpImageUpload token={token} />
    </Container>
  );
}
