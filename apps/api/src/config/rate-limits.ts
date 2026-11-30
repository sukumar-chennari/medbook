// How many requests one visitor (IP address) may make, per window.
// These numbers are decisions, not magic: each one answers "what would a normal person do,
// and what would an attacker do?"
export interface LimitRule {
  limit: number;
  windowSeconds: number;
}

export interface RateLimits {
  login: LimitRule;
  register: LimitRule;
  refresh: LimitRule;
}

export const defaultRateLimits: RateLimits = {
  // A person mistypes a password a couple of times. 5 per minute stops password guessing
  // (the brief: "5 login attempts per minute per IP") while rarely bothering real users.
  login: { limit: 5, windowSeconds: 60 },
  // Nobody creates more than a few accounts in an hour. Slows down mass fake sign-ups.
  register: { limit: 10, windowSeconds: 60 * 60 },
  // The web app refreshes about once per 15 minutes. Generous, but stops hammering.
  refresh: { limit: 30, windowSeconds: 60 },
};
