import type { NextFunction, Request, Response } from "express";

interface RateBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
}) {
  const buckets = new Map<string, RateBucket>();

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const userKey =
      (req as { currentUser?: { id?: number } }).currentUser?.id?.toString() ??
      req.ip ??
      "unknown";
    const key = `${options.keyPrefix}:${userKey}`;

    const existing = buckets.get(key);
    if (!existing || now > existing.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (existing.count >= options.maxRequests) {
      const retryAfterSec = Math.ceil((existing.resetAt - now) / 1000);
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(429).json({
        error: `Rate limit exceeded. Please retry in ${retryAfterSec}s.`,
      });
      return;
    }

    existing.count += 1;
    next();
  };
}
