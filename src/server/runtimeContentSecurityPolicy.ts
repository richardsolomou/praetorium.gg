export function runtimeContentSecurityPolicy(policy: string, imageOrigin: string): string {
  return policy.includes(imageOrigin) ? policy : policy.replace(/(img-src[^;]*)/, `$1 ${imageOrigin}`)
}
