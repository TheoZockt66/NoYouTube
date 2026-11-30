import { Suspense } from 'react'
import { Container, Loader } from '@mantine/core'
import { VideoFeed } from '@/components/VideoFeed'

export default async function SourcePage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params
    return <Suspense fallback={<Container py="xl"><Loader /></Container>}><VideoFeed key={id} sourceId={id} /></Suspense>
}
