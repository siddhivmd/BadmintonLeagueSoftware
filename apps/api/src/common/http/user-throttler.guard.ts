import { Injectable, type ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { AppRequest } from '../auth/types.js';

/**
 * Rate limits per signed-in user, falling back to the IP for anonymous calls. Owners usually
 * bid from the same venue Wi-Fi, so an IP-only limit would throttle them all together.
 * Runs after JwtAuthGuard so req.user is set.
 */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  override canActivate(context: ExecutionContext): Promise<boolean> {
    // Only HTTP routes are rate limited here; sockets cannot change state.
    return context.getType() === 'http' ? super.canActivate(context) : Promise.resolve(true);
  }

  protected override getTracker(req: Record<string, unknown>): Promise<string> {
    const r = req as unknown as AppRequest;
    return Promise.resolve(r.user ? `user:${r.user.id}` : `ip:${r.ip}`);
  }
}
