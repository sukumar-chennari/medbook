import type { Request } from 'express';

// Who is the visitor? Their IP address. Two small details:
//  - "::ffff:1.2.3.4" is just how Node writes the IPv4 address 1.2.3.4, so strip the prefix.
//  - req.ip is only the real visitor if Express is told how many proxies (like Nginx) stand in
//    front of it ("trust proxy", set in app.ts). Otherwise everyone would share Nginx's IP.
export function clientIp(req: Request): string {
  return (req.ip ?? 'unknown').replace(/^::ffff:/, '');
}
