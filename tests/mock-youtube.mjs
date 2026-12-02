// Used only by the isolated local preview process.
if (process.env.NOYOUTUBE_TEST_UPSTREAM === '1') {
    const originalFetch = globalThis.fetch
    globalThis.fetch = (input, init) => {
        const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
        if (url.hostname === 'www.youtube.com' && url.pathname === '/feeds/videos.xml'
            || url.hostname === 'www.googleapis.com' && url.pathname.startsWith('/youtube/v3/')
            || url.hostname === 'generativelanguage.googleapis.com' && url.pathname.startsWith('/v1beta/models/')) {
            return originalFetch(`http://127.0.0.1:54329/__upstream?${new URLSearchParams({ url: url.href })}`, init)
        }
        return originalFetch(input, init)
    }
}
