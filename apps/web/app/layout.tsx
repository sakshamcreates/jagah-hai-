import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { Navigation } from "./ui";
import "./globals.css";
import "./design.css";
export const metadata: Metadata = {
  title: { default: "Jagah Hai?", template: "%s | Jagah Hai?" },
  description: "Chalne ki jagah. Kamaane ki jagah.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={GeistSans.variable}>
      <body>
        <Navigation />
        <main className="site-width">{children}</main>
      </body>
    </html>
  );
}
