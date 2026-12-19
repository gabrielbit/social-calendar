import { proxyToApi } from "@/lib/mcp-proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return proxyToApi(request, "/.well-known/oauth-protected-resource/mcp");
}
