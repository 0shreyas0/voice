import type { Metadata, Viewport } from 'next';
import { AuthProvider } from '../auth';
import './globals.css';

export const metadata: Metadata = {
  title: 'SilentSignal Operations',
  icons: { icon: 'data:,' },
};

export const viewport: Viewport = {
  colorScheme: 'light dark',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
