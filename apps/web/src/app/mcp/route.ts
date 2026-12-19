import { proxyToApi } from "@/lib/mcp-proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return proxyToApi(request, "/mcp");
}

export function POST(request: Request) {
  return proxyToApi(request, "/mcp");
}

export function DELETE(request: Request) {
  return proxyToApi(request, "/mcp");
}
