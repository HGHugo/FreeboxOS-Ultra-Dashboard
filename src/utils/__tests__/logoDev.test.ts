import { test } from 'node:test';
import assert from 'node:assert/strict';
import { logoUrl, publicLogoToken } from '../logoDev.js';

test('logo.dev uses a public key and preserves the theme option', () => {
  const token = publicLogoToken('  pk_example-123  ');
  assert.equal(logoUrl(token, 'apple.com', true),
    'https://img.logo.dev/apple.com?token=pk_example-123&format=png&theme=dark');
});

test('missing keys, placeholders, private keys and HTML do not request logos', () => {
  for (const value of [undefined, '', 'pk_', 'pk_LOGO_DEV_PUBLIC_KEY', 'sk_example', 'pk_"><script>']) {
    assert.equal(logoUrl(publicLogoToken(value), 'free.fr'), '');
  }
});
