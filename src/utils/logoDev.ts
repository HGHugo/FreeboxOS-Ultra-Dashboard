// Only publish logo.dev client keys. The allowlist also makes the value safe in HTML.
export function publicLogoToken(value?: string): string {
  const token = value?.trim() ?? '';
  return /^pk_[A-Za-z0-9_-]+$/.test(token) && token !== 'pk_LOGO_DEV_PUBLIC_KEY' ? token : '';
}

export function logoUrl(token: string, domain: string, light = false): string {
  return token
    ? `https://img.logo.dev/${domain}?token=${token}&format=png${light ? '&theme=dark' : ''}`
    : '';
}
