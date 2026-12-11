import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
// Fonts are bundled from npm: hospital PCs may have no internet.
import "@fontsource-variable/inter";
import "@fontsource-variable/noto-kufi-arabic";
import "./globals.css";
import Providers from "./providers";

export const metadata: Metadata = {
  title: "Nabd",
  description: "Système d'information hospitalier Nabd",
};

export const viewport: Viewport = { themeColor: "#0e5a45" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr" dir="ltr">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
