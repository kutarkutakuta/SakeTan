import { z } from "zod";
import { authorization } from "@/lib/supabase/server";
import { trustedRequestOrigin } from "@/lib/request-origin";
import { dealerEntries, dealerUrl } from "@/lib/dealer-list";
import { fetchDealerDocument } from "@/lib/dealer-fetch";

const params = z.object({
  url: z.string().max(1500),
  brand: z.string().max(150).optional(),
});
const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  if (!trustedRequestOrigin(request) || !(await authorization()).admin)
    return Response.json(
      { error: "管理者権限が必要です。" },
      { headers, status: 403 },
    );
  const parsed = params.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json(
      { error: "URLを確認してください。" },
      { headers, status: 400 },
    );
  try {
    const url = dealerUrl(parsed.data.url);
    // Local Next has no Worker public-only fetch policy.
    if (
      typeof navigator === "undefined" ||
      navigator.userAgent !== "Cloudflare-Workers"
    ) {
      const { assertPublicUrl } = await import("@/lib/public-url.node");
      await assertPublicUrl(url.href);
    }
    const { document } = await fetchDealerDocument(url.href);
    const entries = document ? dealerEntries(document, parsed.data.brand) : [];
    return Response.json(
      {
        count: entries.length,
        sample: entries.slice(0, 8),
        format: document ? "HTML" : "PDF",
      },
      { headers },
    );
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof Error ? error.message : "取得できませんでした。",
      },
      { headers, status: 422 },
    );
  }
}
