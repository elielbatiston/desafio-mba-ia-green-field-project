import { Throttle } from '@nestjs/throttler';
import type { JwtPayload } from '../auth/auth.types';

const VIDEO_THROTTLE_TTL_MS = 60_000;

/** Requests per minute of each video route. */
export const VIDEO_RATE_LIMITS = {
  INITIATE_UPLOAD: 10,
  SIGN_UPLOAD_PARTS: 60,
  LIST_UPLOAD_PARTS: 60,
  COMPLETE_UPLOAD: 20,
  CANCEL_UPLOAD: 20,
  GET_DETAILS: 120,
  PLAYBACK: 60,
  DOWNLOAD: 60,
} as const;

/**
 * Behind the BFF every request arrives from the same IP, so the count is per
 * user. The global `JwtAuthGuard` runs first and sets `request.user`.
 */
function trackByUser(request: Record<string, unknown>): string {
  return (request.user as JwtPayload).sub;
}

export function ThrottleByUser(limit: number): MethodDecorator {
  return Throttle({
    default: { limit, ttl: VIDEO_THROTTLE_TTL_MS, getTracker: trackByUser },
  });
}
