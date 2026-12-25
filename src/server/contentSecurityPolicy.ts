/**
 * The application's own sources are added here, so recipe updates to `middleware.ts` never conflict with them;
 * `cspPlugin.ts` widens the header at runtime with where each deployment serves pictures from.
 */
export const contentSecurityPolicy: Record<string, string[]> = {
  'default-src': ["'self'"],
  // Start's inline scripts carry no hash or nonce, and adding one here would switch 'unsafe-inline' off for them.
  'script-src': ["'self'", "'unsafe-inline'"],
  'style-src': ["'self'", "'unsafe-inline'"],
  // Faction icons, images in support replies, and the hosted service's avatars, which a production copy carries into a
  // development stack.
  'img-src': ["'self'", 'data:', 'https://cdn.jsdelivr.net', 'https://us-media.posthog.com', 'https://s3.praetorium.gg'],
  'font-src': ["'self'", 'data:'],
  'connect-src': ["'self'"],
  'worker-src': ["'self'", 'blob:'],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
  'frame-ancestors': ["'none'"],
}
