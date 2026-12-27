import { Toaster } from '@/components/retroui';
import TopNav from '@/components/TopNav';
import './global.css';
import type { Metadata } from 'next';
import { Archivo_Black, Space_Grotesk, Space_Mono } from 'next/font/google';
import type { ReactNode } from 'react';

const sans = Space_Grotesk({
  subsets: ['latin'],
  weight: '400',
  variable: '--font-sans',
  display: 'swap',
});

const head = Archivo_Black({
  subsets: ['latin'],
  weight: '400',
  variable: '--font-head',
  display: 'swap',
});

const mono = Space_Mono({
  subsets: ['latin'],
  weight: '400',
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'OpenTabs — AI agents for any web app',
  description:
    'OpenTabs gives AI agents access to any web application through your authenticated browser session. MCP server + Chrome extension + plugin SDK.',
  openGraph: {
    title: 'OpenTabs — AI agents for any web app',
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // The inline script sets the root theme class before hydration.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                if (localStorage.getItem('darkMode') === 'dark') {
                  document.documentElement.classList.add('dark');
                }
              } catch {}
            `,
          }}
        />
      </head>
      <body className={`${head.variable} ${sans.variable} ${mono.variable}`}>
        <div className="bg-background text-foreground">
          <a
            href="#main-content"
            className="bg-primary text-primary-foreground sr-only focus:not-sr-only focus:absolute focus:z-[100] focus:p-4 focus:font-bold">
            Skip to main content
          </a>
          <TopNav />
          <main id="main-content">{children}</main>
          <Toaster />
        </div>
      </body>
    </html>
  );
}
