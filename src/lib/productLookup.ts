import { supabase } from "./supabase";

/** Product details from Open Food Facts (or a sister database), via the product-lookup function. */
export interface ProductInfo {
  barcode: string;
  name: string;
  brand: string | null;
  quantity_text: string | null;
  weight: number | null;
  weight_unit: "oz" | "lb" | "g" | "kg" | null;
  categories: string[];
  has_image: boolean;
  source: string;
  source_name: string;
  url: string;
}

const LOOKUP_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/product-lookup`;

/** Retail barcodes (UPC/EAN) are 8 to 14 digits. Internal HCM- codes aren't looked up. */
export const isRetailBarcode = (code: string) => /^[0-9]{8,14}$/.test(code.trim());

async function call(params: Record<string, string>): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("You're signed out. Sign in again.");
  // GET only, so it also works during a read-only "View as" preview
  return fetch(`${LOOKUP_URL}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string },
  });
}

async function failure(res: Response): Promise<Error> {
  const body = await res.json().catch(() => null);
  return new Error(body?.error ?? "Product lookup isn't available right now.");
}

export async function lookupProduct(barcode: string): Promise<ProductInfo | null> {
  const res = await call({ barcode: barcode.trim() });
  if (!res.ok) throw await failure(res);
  const body = (await res.json()) as { found: boolean; product: ProductInfo | null };
  return body.found ? body.product : null;
}

/** The product photo as a File, ready for the same upload path as a camera photo. */
export async function productPhoto(product: ProductInfo): Promise<File> {
  const res = await call({ barcode: product.barcode, image: "1" });
  if (!res.ok) throw await failure(res);
  const blob = await res.blob();
  const ext = blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg";
  return new File([blob], `product-${product.barcode}.${ext}`, { type: blob.type || "image/jpeg" });
}
