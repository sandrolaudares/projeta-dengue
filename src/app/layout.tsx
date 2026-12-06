import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ 
  subsets: ["latin"],
  variable: '--font-inter',
});

export const metadata: Metadata = {
  title: "Projeta Dengue",
  description: "Projeções de dengue para os 853 municípios de Minas Gerais. Financiamento: FAPEMIG — Fundação de Amparo à Pesquisa do Estado de Minas Gerais, projeto APQ-04929-26.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body className={`${inter.variable} font-sans antialiased`}>
        {children}
      </body>
    </html>
  );
}
