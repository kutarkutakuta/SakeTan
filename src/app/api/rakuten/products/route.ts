import { rakutenProducts } from "@/lib/rakuten-products";

export function GET(request: Request) {
  return rakutenProducts(request, process.env);
}
