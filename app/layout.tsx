import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://photorealism.oxog.dev'),
  openGraph: { type: 'website', locale: 'tr_TR', url: '/', images: [{ url: '/og.jpg', width: 1200, height: 630 }] },
  twitter: { card: 'summary_large_image' },
  title: 'Natürmort: güneşle yeniden çizilen masa',
  description: 'Portakallar, renkli içecekler ve solan laleler. Güneşi oynatın, bütün ışık yeniden hesaplansın.',
};
export const viewport: Viewport = { themeColor: '#14110e' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="tr"><body>{children}</body></html>;
}
