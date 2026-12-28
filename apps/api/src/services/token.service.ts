import { createHash, randomBytes, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { AppError } from '../lib/errors';
import { RefreshToken } from '../models/refresh-token';
import { USER_ROLES, type UserRole } from '../models/user';

// The token-related settings, passed in from the environment (and from tests).
export interface AuthConfig {
  accessSecret: string;
  accessTtlMinutes: number;
  refreshTtlDays: number;
  // Cookies marked "secure" are only sent over HTTPS. True in production, false on localhost.
  secureCookies: boolean;
  // Where visitors find the API: '' or '/api' (config/env.ts, PUBLIC_PATH).
  publicPath?: string;
}

interface TokenUser {
  id: string;
  role: string;
}

// The access token is a JWT: a signed note saying "this is user X with role Y until time T".
// We sign with HS256 (one shared secret) and name the algorithm explicitly,
// so verification can later insist on that exact algorithm.
export function signAccessToken(user: TokenUser, config: AuthConfig): string {
  return jwt.sign({ role: user.role }, config.accessSecret, {
    subject: user.id, // becomes the "sub" claim
    expiresIn: config.accessTtlMinutes * 60, // seconds
    algorithm: 'HS256',
  });
}

export interface AuthUser {
  id: string;
  role: UserRole;
}

// The other half: is this a token we signed, and is it still valid? Used for every request
// (middleware/authenticate.ts) and for every live connection (live/server.ts).
export function verifyAccessToken(
  token: string,
  config: AuthConfig,
): AuthUser & { expiresAt: Date } {
  let payload: string | jwt.JwtPayload;
  try {
    // algorithms: ['HS256'] is important. Without pinning, a forger can claim a different
    // algorithm (the famous "alg: none" trick) and skip the signature check entirely.
    payload = jwt.verify(token, config.accessSecret, { algorithms: ['HS256'] });
  } catch (err) {
    // A separate code for "expired" lets the web app know it should refresh and retry,
    // instead of sending the user to the login page.
    if (err instanceof jwt.TokenExpiredError) {
      throw new AppError(401, 'TOKEN_EXPIRED', 'Access token has expired');
    }
    throw new AppError(401, 'INVALID_TOKEN', 'Access token is invalid');
  }

  // The signature is valid, but still check the contents are what we issue.
  const role = typeof payload === 'object' ? payload.role : undefined;
  if (
    typeof payload !== 'object' ||
    typeof payload.sub !== 'string' ||
    typeof payload.exp !== 'number' ||
    !USER_ROLES.includes(role as UserRole)
  ) {
    throw new AppError(401, 'INVALID_TOKEN', 'Access token is invalid');
  }
  return { id: payload.sub, role: role as UserRole, expiresAt: new Date(payload.exp * 1000) };
}

// The refresh token is NOT a JWT. It is 32 random bytes, which nobody can guess or forge.
// Whether it is valid is decided by looking it up in our database.
// A fast SHA-256 is fine for hashing it (unlike passwords) because the token is already
// random and long, so there is nothing to "guess" by brute force.
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// An invite link carries the same kind of random token. It is shown once, to the admin who made it;
// the database keeps only the hash (decision 062).
const INVITE_HOURS = 72;

export function newInvite(now: Date = new Date()) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + INVITE_HOURS * 60 * 60 * 1000);
  return { token, tokenHash: hashToken(token), expiresAt };
}

export async function issueSession(
  user: TokenUser,
  config: AuthConfig,
  family: string = randomUUID(),
) {
  const refreshToken = randomBytes(32).toString('base64url');
  const refreshExpiresAt = new Date(Date.now() + config.refreshTtlDays * 24 * 60 * 60 * 1000);

  await RefreshToken.create({
    userId: user.id,
    tokenHash: hashToken(refreshToken),
    family,
    expiresAt: refreshExpiresAt,
  });

  return { accessToken: signAccessToken(user, config), refreshToken, refreshExpiresAt };
}

// Cancels every refresh token that descends from one login (one "family").
// Used on logout, and when a token that was already used shows up again.
export async function revokeFamily(family: string): Promise<void> {
  await RefreshToken.updateMany({ family, revokedAt: null }, { revokedAt: new Date() });
}

// Ends every login of one person, on every device. Used when an account is switched off.
export async function revokeAllSessions(userId: string): Promise<void> {
  await RefreshToken.updateMany({ userId, revokedAt: null }, { revokedAt: new Date() });
}
