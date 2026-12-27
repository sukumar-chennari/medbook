import type { RequestHandler } from 'express';
import { AppError } from '../lib/errors';
import { verifyAccessToken, type AuthConfig, type AuthUser } from '../services/token.service';

// Tells TypeScript that after this middleware runs, "req.user" exists.
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

// Guard 1: "Who are you?"
// Reads the access token from "Authorization: Bearer <token>", checks it, and writes
// the user's id and role onto the request. It never touches the database: the signature
// and the expiry time are enough, which is what makes access tokens fast.
export function authenticate(config: AuthConfig): RequestHandler {
  return (req, _res, next) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new AppError(
        401,
        'NO_TOKEN',
        'Send an access token as "Authorization: Bearer <token>"',
      );
    }
    const { id, role } = verifyAccessToken(header.slice('Bearer '.length).trim(), config);
    req.user = { id, role };
    next();
  };
}
