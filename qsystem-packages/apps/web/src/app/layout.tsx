import './layers.css';
import './globals.css';
import * as stylex from '@stylexjs/stylex';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Be_Vietnam_Pro, IBM_Plex_Mono, IBM_Plex_Sans } from 'next/font/google';
import { ToastRegion } from '../components/ToastHost';
import { ThemeProvider } from '../lib/theme';

const layoutStyles = stylex.create({
  body: {
    minHeight: '100dvh',
    margin: 0,
  },
});

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
  variable: '--qs-font-sans',
});

const beVietnamPro = Be_Vietnam_Pro({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
  variable: '--qs-font-display',
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
  variable: '--qs-font-mono',
});

export const metadata: Metadata = {
  title: {
    template: '%s | QSystem',
    default: 'QSystem',
  },
  description: 'Không gian làm việc của QSystem.',
};

// Runs before first paint so an existing light, system, or preset preference never flashes.
// Synchronizes `data-theme`, `data-astryx-theme`, and `<meta name="color-scheme">` immediately.
const THEME_SCRIPT = `(function(){var p='dark',t='dark',c='dark',pr='qsystem';try{var s=localStorage.getItem('qsystem-theme');if(s==='light'){p='light';t='light';c='light';}else if(s==='system'){p='system';c='light dark';t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';}var sp=localStorage.getItem('qsystem-theme-preset');if(sp==='qsystem'||sp==='stone'||sp==='neutral'){pr=sp;}}catch(e){}document.documentElement.setAttribute('data-theme',t);document.documentElement.setAttribute('data-astryx-theme',pr);var m=document.querySelector('meta[name="color-scheme"]');if(m)m.setAttribute('content',c);})();`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  let nonce: string | undefined;
  try {
    const hdrs = await headers();
    nonce = hdrs.get('x-nonce') ?? undefined;
  } catch {
    nonce = undefined;
  }

  return (
    <html
      lang="vi"
      data-theme="dark"
      data-astryx-theme="qsystem"
      className={`${ibmPlexSans.variable} ${beVietnamPro.variable} ${ibmPlexMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <meta name="color-scheme" content="dark light" />
        <meta name="text-scale" content="scale" />
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body {...stylex.props(layoutStyles.body)}>
        <ThemeProvider>
          {children}
          <ToastRegion position="bottom-right" />
        </ThemeProvider>
      </body>
    </html>
  );
}
