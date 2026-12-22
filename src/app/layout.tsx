import type { Metadata, Viewport } from "next";
import "@fontsource/bowlby-one/latin-400.css";
import "@fontsource-variable/familjen-grotesk/index.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Letter Rip",
  description: "Say a word, rip off its letter, don't get caught by the clock. A live party game for 2 to 10 phones.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#1d4a4f",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh bg-wall font-sans text-chalk antialiased">{children}</body>
    </html>
  );
}
