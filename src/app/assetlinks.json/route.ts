import { NextResponse } from 'next/server'

/**
 * Served at /.well-known/assetlinks.json via the rewrite in next.config.js.
 *
 * This is the Digital Asset Links file that lets the Android Trusted Web
 * Activity (the Google Play wrapper built with Bubblewrap) open the site
 * full-screen, without a browser address bar. The package name and signing
 * certificate fingerprints must match the wrapper exactly or the association
 * silently fails and the app falls back to a custom tab.
 *
 * Values come from env vars so the fingerprint can be rotated after a
 * Play/keystore change without touching code:
 *   ANDROID_APP_PACKAGE          e.g. com.businessbot.gh
 *   ANDROID_SHA256_FINGERPRINTS  comma-separated SHA-256 cert fingerprints
 */
export const dynamic = 'force-dynamic'

const PACKAGE_NAME = process.env.ANDROID_APP_PACKAGE || 'com.businessbot.gh'

function fingerprints(): string[] {
  return (process.env.ANDROID_SHA256_FINGERPRINTS || '')
    .split(',')
    .map((value) => value.trim().toUpperCase())
    .filter(Boolean)
}

export function GET() {
  const data = [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: PACKAGE_NAME,
        sha256_cert_fingerprints: fingerprints(),
      },
    },
  ]

  return NextResponse.json(data, {
    headers: {
      'Cache-Control': 'public, max-age=3600',
    },
  })
}
