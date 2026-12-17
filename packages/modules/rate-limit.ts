export class TooManyRequests extends Error {
  constructor(message = "Terlalu banyak permintaan. Coba lagi sebentar.") {
    super(message);
  }
}

type Bucket = { count: number; resetAt: number };
const memoryBuckets = new Map<string, Bucket>();

export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): void {
  const now = Date.now();
  if (memoryBuckets.size > 5000) {
    for (const [k, b] of memoryBuckets) {
      if (b.resetAt <= now) memoryBuckets.delete(k);
    }
  }
  const current = memoryBuckets.get(key);
  if (!current || current.resetAt <= now) {
    memoryBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return;
  }
  if (current.count >= limit) throw new TooManyRequests();
  current.count += 1;
}
