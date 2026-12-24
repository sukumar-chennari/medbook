import argon2 from 'argon2';
import { AppError, isDuplicateKeyError } from '../lib/errors';
import { RefreshToken } from '../models/refresh-token';
import { User, type UserRole } from '../models/user';
import type { AcceptInviteInput, LoginInput, RegisterInput } from '../schemas/auth';
import { hashToken, issueSession, revokeFamily, type AuthConfig } from './token.service';

interface UserLike {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: Date;
}

// Only the fields that are safe to show. passwordHash is never included.
function toPublicUser(user: UserLike) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}

export async function registerUser({ name, email, password }: RegisterInput) {
  // Never store the password itself, only its argon2 hash.
  const passwordHash = await argon2.hash(password);

  try {
    // No "role" is passed in, so the model's default ('patient') is always used.
    const user = await User.create({ name, email, passwordHash });
    return toPublicUser(user as unknown as UserLike);
  } catch (err) {
    // We just try to save and let the database's unique index be the judge.
    // "Check if the email exists, then save" has a gap: two requests arriving together
    // can both pass the check. The index closes that gap.
    if (isDuplicateKeyError(err)) {
      throw new AppError(409, 'EMAIL_TAKEN', 'An account with this email already exists');
    }
    throw err;
  }
}

// A real argon2 hash of a throwaway password, created once. See loginUser for why.
let dummyHash: Promise<string> | undefined;
function getDummyHash(): Promise<string> {
  dummyHash ??= argon2.hash('this-password-is-never-used');
  return dummyHash;
}

export async function loginUser({ email, password }: LoginInput, config: AuthConfig) {
  // passwordHash is hidden by default, so we ask for it explicitly here.
  const user = await User.findOne({ email }).select('+passwordHash');

  // Always do one argon2 check, even when the email is unknown. Hashing is slow (~50ms), so
  // "unknown email" would otherwise answer much faster than "wrong password", and an attacker
  // could time the responses to discover which emails have accounts (a timing attack).
  const passwordOk = await argon2.verify(user?.passwordHash ?? (await getDummyHash()), password);

  // Same error and same words for "no such email" and "wrong password", on purpose.
  // "No password yet" (an invited doctor) must be refused here too: without that check, the
  // throwaway password above would open the account.
  if (!user?.passwordHash || !passwordOk) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password');
  }
  // Only said to someone who knows the password, so a stranger learns nothing.
  if (!user.active) {
    throw new AppError(403, 'ACCOUNT_OFF', 'This account is switched off. Please ask the clinic');
  }

  const session = await issueSession({ id: user.id as string, role: user.role }, config);
  return { user: toPublicUser(user as unknown as UserLike), ...session };
}

const INVALID_REFRESH = () =>
  new AppError(401, 'INVALID_REFRESH_TOKEN', 'Session is no longer valid. Please log in again');

// Swap a refresh token for a fresh pair ("rotation"). Each refresh token works exactly once.
export async function refreshSession(token: string, config: AuthConfig) {
  const tokenHash = hashToken(token);
  const now = new Date();

  // ONE atomic step: "find this token if it is still unused and unexpired, and mark it used."
  // Because it is a single database operation, if two requests present the same token at the
  // same moment, only one of them can win. (Same idea as the unique email index.)
  const claimed = await RefreshToken.findOneAndUpdate(
    { tokenHash, revokedAt: null, expiresAt: { $gt: now } },
    { revokedAt: now },
  );

  if (!claimed) {
    // It might be unknown, expired, or ALREADY USED. Already-used is the dangerous case:
    // a legitimate user only ever has the newest token, so an old one coming back means a copy
    // exists somewhere (stolen). We cancel the whole family, which logs out both the thief
    // and the real user, who then has to log in again. Safe, and it stops the thief.
    const existing = await RefreshToken.findOne({ tokenHash });
    if (existing?.revokedAt) await revokeFamily(existing.family);
    throw INVALID_REFRESH();
  }

  // Read the user fresh from the database, so a changed role, a deleted account or one that was
  // switched off takes effect at the next refresh (within 15 minutes) instead of staying frozen in
  // an old token.
  const user = await User.findById(claimed.userId);
  if (!user?.active) {
    await revokeFamily(claimed.family);
    throw INVALID_REFRESH();
  }

  // Same family, new token: the chain continues from the one we just used up.
  const session = await issueSession(
    { id: user.id as string, role: user.role },
    config,
    claimed.family,
  );
  return { user: toPublicUser(user as unknown as UserLike), ...session };
}

// Logout = cancel the refresh token's whole family. Always succeeds quietly,
// so it never reveals whether a given token was real.
export async function logoutSession(token: string | undefined): Promise<void> {
  if (!token) return;
  const existing = await RefreshToken.findOne({ tokenHash: hashToken(token) });
  if (existing) await revokeFamily(existing.family);
}

// An invited doctor opens the link and chooses a password (decision 062).
export async function acceptInvite({ token, password }: AcceptInviteInput) {
  const passwordHash = await argon2.hash(password);

  // ONE atomic step again: "find the account with this invite, if it is still good, and turn the
  // invite into a password". So a link works exactly once, even if it is opened twice at once.
  const user = await User.findOneAndUpdate(
    {
      inviteTokenHash: hashToken(token),
      inviteExpiresAt: { $gt: new Date() },
      active: { $ne: false },
    },
    { $set: { passwordHash }, $unset: { inviteTokenHash: 1, inviteExpiresAt: 1 } },
    { returnDocument: 'after' },
  );
  if (!user) {
    throw new AppError(
      400,
      'INVALID_INVITE',
      'This link has expired or was already used. Please ask the clinic for a new one',
    );
  }
  return toPublicUser(user as unknown as UserLike);
}

// The logged-in user's own details (used by GET /auth/me).
export async function getCurrentUser(userId: string) {
  const user = await User.findById(userId);
  // The token can outlive the account (up to 15 minutes), so check the user still exists.
  if (!user) throw new AppError(401, 'USER_NOT_FOUND', 'This account no longer exists');
  return toPublicUser(user as unknown as UserLike);
}
