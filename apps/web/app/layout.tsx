import type { Metadata } from 'next';
import './globals.css';
import Navigation from '@/components/Navigation';
import LocaleHtmlLang from '@/components/LocaleHtmlLang';
import ChatWorkspace from '@/components/ChatWorkspace';

export const metadata: Metadata = {
  title: 'MCP Nexus',
  description: 'MCP in Turbo monorepo',
  icons: {
    icon: [
      {
        url: '/logo/logo-light.svg',
        media: '(prefers-color-scheme: light)',
      },
      {
        url: '/logo/logo-dark.svg',
        media: '(prefers-color-scheme: dark)',
      }
    ],
    apple: '/logo/apple-touch-icon.png'
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body className="antialiased">
        <LocaleHtmlLang />
        <div className="flex flex-col min-h-dvh bg-linear-to-b from-gray-950 via-gray-900 to-gray-950 text-gray-100">
          <Navigation />
          <main className="flex-1 pt-16">
            <ChatWorkspace />
            {children}
          </main>
        </div>
      </body>
    </html>
  );
}
