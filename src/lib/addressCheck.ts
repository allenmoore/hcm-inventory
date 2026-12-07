import { functionError, getFunction } from "./functions";

export interface AddressSuggestion {
  address_line1: string;
  city: string;
  state: string;
  postal_code: string;
}

export type AddressCheck =
  | { status: "match"; suggestion: AddressSuggestion; matched_address: string; same: boolean }
  | { status: "no_match" };

/** Look a US address up in the US Census Bureau's address database (via the address-check function). */
export async function checkUsAddress(a: { line1: string; city: string; state: string; postal_code: string }): Promise<AddressCheck> {
  const res = await getFunction("address-check", a);
  if (!res.ok) throw await functionError(res, "The address check isn't available right now.");
  return res.json();
}
