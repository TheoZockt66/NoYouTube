import type { Metadata, Viewport } from "next";
import { ColorSchemeScript, MantineProvider } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import AuthProvider from '@/components/AuthProvider';
import { NavBarWrapper } from '@/components/NavBarWrapper';
import { PlaybackProvider } from '@/components/PlaybackProvider'
import { UsageLimitProvider } from '@/components/UsageLimitProvider'
import { AppServiceWorker } from '@/components/AppServiceWorker'
import { SyncProvider } from '@/components/SyncProvider'
import { theme } from '@/lib/theme';
import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import "./globals.css";

export const metadata: Metadata = {
    title: "NoYoutube - Dein YouTube Feed",
    description: "Personalisierter YouTube Feed ohne Ablenkung",
    applicationName: 'NoYoutube',
    icons: { apple: '/icons/apple-touch-icon.png' },
    appleWebApp: {
        capable: true,
        statusBarStyle: 'black-translucent',
        title: 'NoYoutube',
    },
    formatDetection: {
        telephone: false,
    },
};

export const viewport: Viewport = {
    width: 'device-width',
    initialScale: 1,
    themeColor: '#000000',
};

export default function RootLayout({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html lang="de" suppressHydrationWarning>
            <head>
                <ColorSchemeScript defaultColorScheme="dark" />
            </head>
            <body>
                <MantineProvider theme={theme} defaultColorScheme="dark">
                    <AppServiceWorker />
                    <Notifications position="top-center" />
                    <AuthProvider>
                        <UsageLimitProvider>
                            <SyncProvider>
                                <PlaybackProvider>
                                    {children}
                                    <NavBarWrapper />
                                </PlaybackProvider>
                            </SyncProvider>
                        </UsageLimitProvider>
                    </AuthProvider>
                </MantineProvider>
            </body>
        </html>
    );
}
