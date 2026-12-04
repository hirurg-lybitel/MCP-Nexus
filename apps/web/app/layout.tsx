import type { Metadata } from 'next';
import './globals.css';
import Navigation from '@/components/Navigation';
import LocaleHtmlLang from '@/components/LocaleHtmlLang';
import ChatWorkspace from '@/components/ChatWorkspace';

export const metadata: Metadata = {
  title: 'MCP Nexus',
  description: 'Read-only chat for exploring balances, turnover and documents in Gedemin accounting databases on Firebird 5.',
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
        <div className="nx-shell flex min-h-dvh flex-col">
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
