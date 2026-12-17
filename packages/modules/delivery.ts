export const BANYUWANGI_DISTRICTS = [
  "Banyuwangi",
  "Licin",
  "Rogojampi",
  "Glagah",
  "Giri",
  "Kabat",
  "Singojuruh",
  "Songgon",
  "Kalipuro",
  "Genteng",
  "Muncar",
  "Cluring",
  "Srono",
  "Gambiran",
  "Glenmore",
  "Kalibaru",
  "Wongsorejo",
  "Blimbingsari",
] as const;

export function shippingFee(
  storeDistrict: string,
  fulfillment: "PICKUP" | "COURIER" = "PICKUP",
  deliveryDistrict?: string,
): number {
  if (fulfillment !== "COURIER") return 0;
  const from = storeDistrict.trim().toLowerCase();
  const to = (deliveryDistrict ?? "").trim().toLowerCase();
  return from && to && from === to ? 8000 : 14000;
}
