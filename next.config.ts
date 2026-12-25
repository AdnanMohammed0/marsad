import type { NextConfig } from 'next'

const config: NextConfig = {
  poweredByHeader: false,
  // These start programs or load files shipped beside them, so they have to stay in node_modules.
  serverExternalPackages: ['@anthropic-ai/claude-agent-sdk', 'playwright-core', '@modelcontextprotocol/sdk'],
  turbopack: { root: import.meta.dirname },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
      ],
    }]
  },
}
export default config
