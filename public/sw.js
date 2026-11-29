self.addEventListener('push', event => {
    let payload
    try { payload = event.data?.json() } catch { return }
    if (!payload) return
    event.waitUntil(self.registration.showNotification(payload.title || 'NoYoutube', {
        body: payload.body || 'Neue Videos in deinen Kategorien',
        icon: '/icons/icon-192.png',
        tag: payload.tag || 'noyoutube-new-videos',
        data: { url: payload.url || '/' },
    }))
})

self.addEventListener('notificationclick', event => {
    event.notification.close()
    const candidate = new URL(event.notification.data?.url || '/', self.location.origin)
    const target = candidate.origin === self.location.origin ? candidate.href : self.location.origin
    event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async clients => {
        for (const client of clients) {
            if (client.url === target && 'focus' in client) return client.focus()
        }
        return self.clients.openWindow(target)
    }))
})
