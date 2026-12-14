import type { Metadata } from "next";
import { Press_Start_2P } from "next/font/google";
import "@fontsource/dejavu-mono/latin-400.css";
import "@fontsource/dejavu-mono/latin-700.css";
import { ThemeProvider } from "@/lib/theme/ThemeProvider";
import { ScoopChrome } from "@/components/ScoopChrome";
import "./globals.css";

/** Pixel wordmark, same face PyBlock uses for its mark. */
const pixel = Press_Start_2P({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-press-start",
});

export const metadata: Metadata = {
  title: "Scoop — Neapolitan read-only wallet",
  description: "Catalog Core and Knots UTXO presence, movement, and likely replays.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={pixel.variable}>
        <ThemeProvider>
          <ScoopChrome>{children}</ScoopChrome>
        </ThemeProvider>
      </body>
    </html>
  );
}
