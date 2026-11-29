import type { NextConfig } from "next";

const nextConfig: NextConfig = {
    agentRules: false,
    devIndicators: false,
    async headers() {
        return [
            { source: '/:path*', headers: [{ key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }] },
            { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-store, max-age=0' }, { key: 'Service-Worker-Allowed', value: '/' }] },
        ]
    },
    images: {
        remotePatterns: [
            {
                protocol: 'https',
                hostname: 'i.ytimg.com',
            },
            {
                protocol: 'https',
                hostname: 'yt3.ggpht.com',
            },
            {
                protocol: 'https',
                hostname: 'i9.ytimg.com',
            },
        ],
    },
};

export default nextConfig;
