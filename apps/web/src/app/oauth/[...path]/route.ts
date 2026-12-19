import { proxyToApi } from "@/lib/mcp-proxy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function proxy(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  return proxyToApi(request, `/oauth/${path.join("/")}`);
}

export const GET = proxy;
export const POST = proxy;
