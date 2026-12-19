export function playbackProgress(userId: string, videoId: string) {
    const key = `noyoutube:progress:${userId}:${videoId}`
    return {
        start() {
            try {
                const seconds = Number(localStorage.getItem(key))
                return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : 0
            } catch { return 0 }
        },
        save(seconds: number) {
            if (!Number.isFinite(seconds) || seconds < 0) return
            try {
                if (seconds < 1) localStorage.removeItem(key)
                else localStorage.setItem(key, String(Math.floor(seconds)))
            } catch { /* Playback still works with storage disabled. */ }
        },
    }
}
