import type { Request } from 'express';
import type { UserRole } from '../../generated/prisma/enums.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface AppRequest extends Request {
  user?: AuthUser;
}

/** Staff can see and run every auction; owners only their own data. */
export const isStaff = (u: AuthUser) => u.role === 'ADMIN' || u.role === 'AUCTIONEER';
