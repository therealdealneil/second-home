import type { Metadata } from "next";
import { JetBrains_Mono, Lora, Source_Sans_3 } from "next/font/google";
import { SiteFooter } from "@/components/SiteFooter";
import "./globals.css";

const lora = Lora({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  style: ["normal", "italic"],
  variable: "--font-lora",
  display: "swap",
});

const sourceSans3 = Source_Sans_3({
  subsets: ["latin"],
  weight: ["400", "600", "700"],
  variable: "--font-source-sans-3",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["500", "600"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://getsecondhome.com"),
  title: {
    default: "Second Home | Gujarat → Greater San Antonio Neighborhood Map",
    template: "%s | Second Home",
  },
  description:
    "Explore where families from your Gujarat hometown live across Greater San Antonio neighborhoods. Privacy-first, k-anonymous H3 neighborhood density map.",
  keywords: [
    "Second Home",
    "Gujarati community San Antonio",
    "Gujarat to San Antonio",
    "Stone Oak Gujarati families",
    "Medical Center San Antonio Gujarat",
    "H3 neighborhood map",
  ],
  openGraph: {
    type: "website",
    url: "https://getsecondhome.com",
    siteName: "Second Home",
    title: "Second Home | Gujarat → Greater San Antonio Neighborhood Map",
    description:
      "See how many households from your Gujarat hometown live near Stone Oak, Medical Center, Alamo Ranch, and across Greater San Antonio.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Second Home | Gujarat → Greater San Antonio Neighborhood Map",
    description:
      "Privacy-first neighborhood discovery for the Gujarat → Greater San Antonio corridor.",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${lora.variable} ${sourceSans3.variable} ${jetbrainsMono.variable} h-full antialiased`}
    >
      <head>
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="flex min-h-full flex-col bg-light-surface font-body text-light-on-surface">
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
