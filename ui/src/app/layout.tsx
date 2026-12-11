import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
// Fonts are bundled from npm: hospital PCs may have no internet.
import "@fontsource-variable/ibm-plex-sans";
import "@fontsource/ibm-plex-sans-arabic/400.css";
import "@fontsource/ibm-plex-sans-arabic/500.css";
import "@fontsource/ibm-plex-sans-arabic/600.css";
import "@fontsource/ibm-plex-sans-arabic/700.css";
import "./globals.css";
import Providers from "./providers";

export const metadata: Metadata = {
  title: "Nabd",
  description: "Système d'information hospitalier Nabd",
};

export const viewport: Viewport = { themeColor: "#f6f8f7" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr" dir="ltr">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
