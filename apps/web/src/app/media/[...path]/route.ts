import { createClient } from "@/lib/supabase/server";

export async function GET(_: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  };
  if (path.some((part) => !/^[\w-][\w.-]*$/.test(part))) {
    return new Response(null, { status: 404, headers });
  }
  const db = await createClient();
  const { data, error } = await db.storage.from("media").download(path.join("/"));
  if (error || !data || !/^image\/(jpeg|png|webp|gif|avif|heic|heif)$/i.test(data.type)) {
    return new Response(null, { status: 404, headers });
  }
  return new Response(data, { headers });
}
