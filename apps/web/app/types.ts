export {
  BANYUWANGI_DISTRICTS,
  shippingFee as calcShippingFee,
} from "../../../packages/modules/delivery";

export type Product = {
  photo?: string;
  id: number;
  name: string;
  category: "Camilan" | "Hasil bumi" | "Minuman" | string;
  unit: string;
  price: string;
  bulk_price: string;
  bulk_min: number;
  preorder_days?: number;
  active?: boolean;
  available: number;
  store: string;
  district: string;
  store_id: number;
  license_deadline?: string;
};

export type StoreProduct = {
  id: number;
  name: string;
  category: "Camilan" | "Hasil bumi" | "Minuman";
  unit: string;
  price: string;
  bulk_price: string;
  bulk_min: number;
  preorder_days: number;
  active: boolean;
  on_hand: number;
  reserved: number;
  allocated: number;
  available: number;
};

export type OrderLine = {
  preorder_days?: number | null;
  name: string;
  qty: number;
  price: number;
};

export type Order = {
  shipment?: { tracking: string; carrier: string };
  payments?: string[];
  notifications?: string[];
  id: string;
  channel?: "ONLINE" | "POS";
  detail: string;
  items?: OrderLine[];
  store: string;
  district?: string;
  total: string;
  shipping_fee?: string;
  fulfillment?: "PICKUP" | "COURIER";
  delivery_district?: string;
  delivery_address?: string;
  customer_note?: string;
  payment_method?: "CASH" | "QRIS" | "VA";
  pickup_code?: string;
  dispute_reason?: string;
  resolution_note?: string;
  cash_received?: string;
  change_due?: string;
  status: string;
  created_at: string;
  expires_at?: string;
  delivered_at?: string;
  settled_at?: string;
};

export type IncomingOrder = {
  tracking?: string;
  carrier?: string;
  id: string;
  status: string;
  total: string;
  shipping_fee: string;
  fulfillment: "PICKUP" | "COURIER";
  delivery_district?: string;
  delivery_address?: string;
  customer_note?: string;
  payment_method: "CASH" | "QRIS" | "VA";
  dispute_reason?: string;
  resolution_note?: string;
  created_at: string;
  delivered_at?: string;
  settled_at?: string;
  settle_ready: boolean;
  detail: string;
};

export type ShiftActive = {
  id: string;
  opening_cash: string;
  cash_sales: string;
  note?: string;
  opened_at: string;
};

export type ShiftHistoryItem = {
  id: string;
  opening_cash: string;
  closing_cash_counted: string;
  expected_cash: string;
  variance: string;
  note?: string;
  opened_at: string;
  closed_at: string;
};

export type PayoutRecord = {
  id: string;
  amount: string;
  destination: string;
  created_at: string;
};

export type DisputeCase = {
  id: string;
  store_id: number;
  store: string;
  district: string;
  total: string;
  fulfillment: "PICKUP" | "COURIER";
  delivery_district?: string;
  dispute_reason?: string;
  created_at: string;
  delivered_at?: string;
  detail: string;
};

export type DistrictStat = {
  district: string;
  stores: number;
  active_products: number;
  orders_count: number;
  gmv_total: string;
  disputed_count: number;
};

export type AuditEntry = {
  id: string;
  store_id?: number | null;
  store_name?: string | null;
  action: string;
  target: string;
  detail: string | null;
  created_at: string;
};

export type ProviderStatus = {
  env: "local" | "sandbox" | "staging";
  payment: "doku_sandbox" | "local_simulator";
  whatsapp: "whatsapp_cloud" | "local_outbox";
  shipping: "carrier_sandbox" | "local_simulator";
  dokuWebhookReady: boolean;
  whatsappReady: boolean;
  shippingReady: boolean;
  publicReleaseReady: boolean;
};

export type LicensedStoreItem = {
  id: number;
  name: string;
  district: string;
  license_deadline: string;
  review_state?: "APPROVED" | "PENDING" | "REVISION";
};

export type Account = {
  factorConfigured?: boolean;
  mfa?: boolean;
  user_id?: string;
  display_name?: string;
  verified?: boolean;
  operator?: boolean;
  providers?: ProviderStatus;
  auditLogs?: AuditEntry[];
  sales?: { label: string; amount: string; receipts: number }[];
  review?: {
    attachment?: string;
    state: "APPROVED" | "PENDING" | "REVISION";
    note: string;
  };
  queue?: {
    attached: boolean;
    id: string;
    name: string;
    district: string;
    note: string;
  }[];
  disputes?: DisputeCase[];
  districts?: DistrictStat[];
  licensedStores?: LicensedStoreItem[];
  role?: "OWNER" | "CASHIER";
  pending?: { code: string; store: string; expires: string };
  staff?: { id: string; name: string; active: boolean }[];
  storeProducts?: StoreProduct[];
  incomingOrders?: IncomingOrder[];
  shift?: {
    active: ShiftActive | null;
    history: ShiftHistoryItem[];
  };
  wallet?: {
    reconciliation: { checked: number; mismatches: number };
    settledTotal: string;
    paidOut: string;
    availablePayout: string;
    payouts: PayoutRecord[];
  };
  store_id?: number;
  name?: string;
  district?: string;
  license_deadline?: string;
  held?: string;
  cash?: string;
  messages?: string[];
};

export const amount = (n: number | string) =>
  "Rp" + Number(n || 0).toLocaleString("id-ID");

export const unitPrice = (p: Product, q: number) =>
  Number(p.bulk_min && q >= p.bulk_min ? p.bulk_price : p.price);

export const ORDER_LABELS: Record<string, string> = {
  DECLINED: "Pembayaran ditolak",
  SHIPPED: "Paket dikirim",
  PENDING: "Menunggu pembayaran",
  PAID: "Siap diambil / dikirim",
  DELIVERED: "Barang diterima · dana tertahan",
  SETTLED: "Selesai · dana cair ke toko",
  CASH: "Tunai lunas",
  CANCELLED: "Dibatalkan",
  DISPUTED: "Dalam sengketa",
  REFUNDED: "Dana dikembalikan",
  EXPIRED: "Kedaluwarsa",
};

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  "order.pay": "Pembayaran pesanan",
  "order.decline": "Pembayaran ditolak",
  "order.cancel": "Pesanan dibatalkan",
  "order.ship": "Resi pengiriman dibuat",
  "order.pickup": "Serah terima pesanan",
  "order.dispute": "Komplain pesanan diajukan",
  "order.refund": "Pengembalian dana diproses",
  "order.release": "Dana escrow dicairkan",
  "shift.open": "Shift kasir dibuka",
  "shift.close": "Shift kasir ditutup",
  "product.create": "Produk baru ditambahkan",
  "product.update": "Produk diperbarui",
  "inventory.adjust": "Stok disesuaikan",
  "wallet.payout": "Pencairan saldo toko",
  "staff.approve": "Kasir disetujui",
  "staff.deny": "Permintaan kasir ditolak",
  "staff.revoke": "Akses kasir dicabut",
  "store.create": "Toko didaftarkan",
  "store.renew_license": "Izin OSS diperpanjang",
  "review.submit": "Pengajuan peninjauan toko",
  "review.decide": "Keputusan peninjauan toko",
  "regional.create": "Permintaan layanan daerah",
  "regional.update": "Status layanan daerah diubah",
  "webhook.doku": "Webhook DOKU diproses",
};
