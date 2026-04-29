import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Cygnify Sourcing Agent",
  description: "AI-assisted candidate sourcing with Gemini and Exa."
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
