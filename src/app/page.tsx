import { Suspense } from 'react'
import { Container, Loader } from '@mantine/core'
import { VideoFeed } from '@/components/VideoFeed'

export default function FeedPage() {
    return <Suspense fallback={<Container py="xl"><Loader /></Container>}><VideoFeed /></Suspense>
}
