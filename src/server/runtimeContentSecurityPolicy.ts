/** Lets pages show pictures from where this deployment serves them, which only its settings say. */
export function runtimeContentSecurityPolicy(policy: string, imageOrigin: string): string {
  return policy.includes(imageOrigin) ? policy : policy.replace(/(img-src[^;]*)/, `$1 ${imageOrigin}`)
}
