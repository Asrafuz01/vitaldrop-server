export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function safeContainsRegex(value: string): RegExp {
  return new RegExp(escapeRegex(value.trim().slice(0, 120)), 'i');
}

export function createRateLimiter(opts: { windowMs: number; max: number }) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (key: string): boolean => {
    const now = Date.now();
    const record = hits.get(key);
    if (!record || record.resetAt < now) {
      hits.set(key, { count: 1, resetAt: now + opts.windowMs });
      return false;
    }
    record.count += 1;
    return record.count > opts.max;
  };
}
