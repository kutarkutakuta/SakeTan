import { shoppingProducts } from "@/lib/shopping-products";

export function GET(request: Request) {
  return shoppingProducts(request, process.env);
}
