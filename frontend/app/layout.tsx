import type { Metadata } from "next";
import { Geist_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-plus-jakarta-sans",
  display: "swap",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Sponsy AI — Workspace Perencanaan & Valuasi Sponsorship",
  description:
    "Platform perencanaan, valuasi deterministik, pencocokan merek berbasis lokasi, dan orkestrasi proposal sponsorship berbasis AI.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="id"
      className={`${plusJakartaSans.variable} ${geistMono.variable} dark`}
    >
      <body className="min-h-screen bg-[#090A0F] font-sans text-[#F8FAFC] antialiased selection:bg-[#C3F55B]/25 selection:text-[#F8FAFC]">
        {children}
      </body>
    </html>
  );
}