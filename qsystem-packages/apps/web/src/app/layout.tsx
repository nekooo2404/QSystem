import './layers.css';
import './globals.css';
import * as stylex from '@stylexjs/stylex';
import type { Metadata, Viewport } from 'next';
import { cookies, headers } from 'next/headers';
import { Be_Vietnam_Pro, IBM_Plex_Mono, IBM_Plex_Sans } from 'next/font/google';
import { ToastRegion } from '../components/ToastHost';
import { MotionProvider } from '../components/ui/MotionProvider';
import { ThemeProvider } from '../lib/theme';
import {
  TEXT_SCALE_STORAGE_KEY,
  THEME_PRESET_STORAGE_KEY,
  THEME_RESOLVED_COOKIE,
  THEME_STORAGE_KEY,
  parseTextScale,
  parseThemeMode,
  parseThemePreference,
  parseThemePreset,
  type TextScalePreference,
  type ThemeMode,
  type ThemePreference,
  type ThemePresetSlug,
} from '../lib/theme-constants';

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
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'QSystem',
  },
  icons: {
    apple: '/qts-logo.png',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f7f6f3' },
    { media: '(prefers-color-scheme: dark)', color: '#111110' },
  ],
};

// Runs before first paint so an existing light, system, preset, or text-scale preference never flashes.
// Synchronizes `data-theme`, `data-astryx-theme`, `data-text-scale`, `<meta name="color-scheme">`, and SSR cookies.
const THEME_SCRIPT = `(function(){var p='light',t='light',c='light',pr='qsystem',ts='normal';try{var s=localStorage.getItem('qsystem-theme');if(s==='dark'){p='dark';t='dark';c='dark';}else if(s==='system'){p='system';c='light dark';t=window.matchMedia&&window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark';}var sp=localStorage.getItem('qsystem-theme-preset');if(sp==='qsystem'||sp==='stone'||sp==='neutral'){pr=sp;}var st=localStorage.getItem('qsystem-text-scale');if(st==='compact'||st==='normal'||st==='large'||st==='xlarge'){ts=st;}var sec=location.protocol==='https:'?'; Secure':'';document.cookie='qsystem-theme='+p+'; path=/; max-age=31536000; SameSite=Lax'+sec;document.cookie='qsystem-theme-resolved='+t+'; path=/; max-age=31536000; SameSite=Lax'+sec;document.cookie='qsystem-theme-preset='+pr+'; path=/; max-age=31536000; SameSite=Lax'+sec;document.cookie='qsystem-text-scale='+ts+'; path=/; max-age=31536000; SameSite=Lax'+sec;}catch(e){}document.documentElement.setAttribute('data-theme',t);document.documentElement.setAttribute('data-astryx-theme',pr);document.documentElement.setAttribute('data-text-scale',ts);var m=document.querySelector('meta[name="color-scheme"]');if(m)m.setAttribute('content',c);})();`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  let nonce: string | undefined;
  let initialPreference: ThemePreference = 'light';
  let initialTheme: ThemeMode = 'light';
  let initialPreset: ThemePresetSlug = 'qsystem';
  let initialTextScale: TextScalePreference = 'normal';
  try {
    const [hdrs, cookieStore] = await Promise.all([headers(), cookies()]);
    nonce = hdrs.get('x-nonce') ?? undefined;
    initialPreference = parseThemePreference(cookieStore.get(THEME_STORAGE_KEY)?.value);
    initialTheme =
      initialPreference === 'system'
        ? parseThemeMode(cookieStore.get(THEME_RESOLVED_COOKIE)?.value, 'dark')
        : initialPreference;
    initialPreset = parseThemePreset(cookieStore.get(THEME_PRESET_STORAGE_KEY)?.value);
    initialTextScale = parseTextScale(cookieStore.get(TEXT_SCALE_STORAGE_KEY)?.value);
  } catch {
    nonce = undefined;
  }

  return (
    <html
      lang="vi"
      data-theme={initialTheme}
      data-astryx-theme={initialPreset}
      data-text-scale={initialTextScale}
      className={`${ibmPlexSans.variable} ${beVietnamPro.variable} ${ibmPlexMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <meta name="color-scheme" content={initialPreference === 'system' ? 'light dark' : initialTheme} />
        <meta name="text-scale" content="scale" />
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body {...stylex.props(layoutStyles.body)}>
        <ThemeProvider
          initialPreference={initialPreference}
          initialTheme={initialTheme}
          initialPreset={initialPreset}
          initialTextScale={initialTextScale}
        >
          <MotionProvider>
            {children}
            <ToastRegion position="bottom-right" />
          </MotionProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
