import type { Metadata } from "next";
import localFont from "next/font/local";
import type { ReactNode } from "react";

import { I18nProvider } from "../components/18nProvider/I18nProvider";

import "./globals.css";

// Figtree (SIL OFL 1.1, see fonts/Figtree-OFL.txt), served from the app so builds need no network.
const figtree = localFont({
  src: [
    { path: "./fonts/figtree-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/figtree-latin-600-normal.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-figtree",
  fallback: ["system-ui", "-apple-system", "Segoe UI", "sans-serif"],
});

export const metadata: Metadata = {
  title: "Buzzy Finance",
  description: "Seus gastos, seu orçamento e suas economias em um só lugar.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className={`${figtree.variable} bg-background font-sans text-ink antialiased`}>
        <I18nProvider>{children}</I18nProvider>
      </body>
    </html>
  );
}
