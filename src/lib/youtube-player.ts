export interface YouTubePlayer {
    destroy: () => void
    playVideo: () => void
    pauseVideo: () => void
    getCurrentTime: () => number
}

interface PlayerOptions {
    videoId: string
    width: string
    height: string
    playerVars: Record<string, string | number>
    events: {
        onReady: (event: { target: YouTubePlayer }) => void
        onStateChange: (event: { data: number }) => void
        onError: (event: { data: number }) => void
        onAutoplayBlocked: () => void
    }
}

declare global {
    interface Window {
        YT?: { Player: new (element: HTMLElement, options: PlayerOptions) => YouTubePlayer }
        onYouTubeIframeAPIReady?: () => void
    }
}

let apiPromise: Promise<NonNullable<Window['YT']>> | null = null

export function loadYouTubePlayer() {
    if (window.YT?.Player) return Promise.resolve(window.YT)
    if (apiPromise) return apiPromise
    apiPromise = new Promise((resolve, reject) => {
        const script = document.createElement('script')
        const timeout = window.setTimeout(() => fail(), 15000)
        const previousCallback = window.onYouTubeIframeAPIReady
        const fail = () => {
            window.clearTimeout(timeout)
            script.remove()
            apiPromise = null
            reject(new Error('Der YouTube Player konnte nicht geladen werden.'))
        }
        window.onYouTubeIframeAPIReady = () => {
            window.clearTimeout(timeout)
            previousCallback?.()
            if (window.YT?.Player) resolve(window.YT)
            else fail()
        }
        script.src = 'https://www.youtube.com/iframe_api'
        script.onerror = fail
        document.head.appendChild(script)
    })
    return apiPromise
}
