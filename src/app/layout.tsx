import type { Metadata, Viewport } from 'next';
import { Fraunces, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

/**
 * One type system across the marketing page and the app.
 *
 * Montserrat carries headings and the wordmark; Plus Jakarta Sans is the UI
 * face. Plex Mono stays for rupee figures only — fixed-width digits are why a
 * ledger column is scannable, and no proportional face gives that.
 */
/*
 * Landing page only. A high-contrast display serif with real character —
 * Fraunces' optical-size axis lets the huge hero settings tighten the way
 * watch-dial and masthead type does. The app never loads it for layout.
 */
const serif = Fraunces({
  subsets: ['latin'],
  // Both styles: without 'italic' next/font ships only the roman, and the
  // browser fakes the italic by slanting it. Fraunces has a true italic with
  // different letterforms, which is what the emphasis lines are set in.
  style: ['normal', 'italic'],
  axes: ['SOFT', 'WONK', 'opsz'],
  variable: '--ff-serif',
  display: 'swap',
});

/*
 * Plus Jakarta Sans, universally — Obsidian Kinetic's one typeface.
 *
 * It carries the UI, the headings and the figures. Rupee amounts used to be
 * set in a separate mono face because fixed-width digits are what make a
 * ledger column scannable; Jakarta has real tabular figures, so `.num` asks
 * for them with `font-variant-numeric: tabular-nums` instead of switching
 * family. One face, and the columns still line up.
 */
const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  variable: '--ff-grotesk',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Money Flow — precision in every entry',
  description:
    'A personal expense ledger that separates what you spent on from who it was with. Replace the spreadsheet, keep the speed.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Lets the header/nav sit under the notch on iOS.
  viewportFit: 'cover',
  // Android Chrome resizes the layout around the keyboard with this; iOS is
  // handled via visualViewport in the Modal.
  interactiveWidget: 'resizes-content',
  // Matches --paper-0 / --ink-0 so the phone's browser chrome continues the page.
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f6f3e5' },
    { media: '(prefers-color-scheme: dark)', color: '#070f0a' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={`${serif.variable} ${jakarta.variable}`}>
      <head>
        {/* Applies the saved theme before first paint so there is no flash. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem('mf-theme');if(t)document.documentElement.setAttribute('data-theme',t)}catch(e){}`,
          }}
        />
        {/* Phones narrower than an iPhone 16 Pro (402pt) shrink the whole interface in proportion, so
            nothing looks larger on a smaller screen. 402 and wider are untouched. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){var d=document.documentElement;function f(){var w=window.innerWidth;d.style.zoom=w<600?String(Math.min(1,Math.max(0.8,w/402))):'';}f();window.addEventListener('resize',f);})();`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
