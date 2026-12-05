const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const qty = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });

export const formatMoney = (n: number | null | undefined) => money.format(Number(n ?? 0));
export const formatQty = (n: number | null | undefined) => qty.format(Number(n ?? 0));
export const formatDate = (s: string) =>
  new Date(s).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
