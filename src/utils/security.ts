export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function safeContainsRegex(value: string): RegExp {
  return new RegExp(escapeRegex(value.trim().slice(0, 120)), 'i');
}

export function createRateLimiter(opts: { windowMs: number; max: number }) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  let ops = 0;
  return (key: string): boolean => {
    const now = Date.now();
    // Periodically prune expired entries to prevent unbounded memory growth
    if (++ops % 250 === 0) {
      for (const [k, v] of hits) {
        if (v.resetAt < now) hits.delete(k);
      }
    }
    const record = hits.get(key);
    if (!record || record.resetAt < now) {
      hits.set(key, { count: 1, resetAt: now + opts.windowMs });
      return false;
    }
    record.count += 1;
    return record.count > opts.max;
  };
}

const SAFE_DATA_IMAGE_RE = /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/;

export function isSafeAvatarUrl(raw: string): boolean {
  if (!raw) return true;
  if (SAFE_DATA_IMAGE_RE.test(raw)) return true;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

