import { permanentRedirect } from "next/navigation";
import { legacyEditIndexHref } from "@/lib/master-navigation";

export default async function EditIndex({
  searchParams,
}: {
  searchParams: Promise<{ type?: string | string[]; q?: string | string[] }>;
}) {
  const { type, q } = await searchParams;
  permanentRedirect(
    legacyEditIndexHref(
      Array.isArray(type) ? type[0] : type,
      Array.isArray(q) ? q[0] : q,
    ),
  );
}
