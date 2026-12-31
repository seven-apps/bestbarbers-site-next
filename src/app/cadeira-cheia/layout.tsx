import type { Metadata } from "next";
import { Vollkorn, Montserrat } from "next/font/google";

const vollkorn = Vollkorn({
  subsets: ["latin"],
  variable: "--font-vollkorn",
  display: "swap",
});

const montserrat = Montserrat({
  subsets: ["latin"],
  variable: "--font-montserrat",
  display: "swap",
});

// LP de captura (tráfego pago) — noindex pra não competir com as páginas de SEO
// nem ser indexada como conteúdo orgânico.
export const metadata: Metadata = {
  title: "Como trazer de volta o cliente que sumiu — guia grátis com as mensagens prontas | BestBarbers",
  description:
    "Baixe o guia gratuito Como trazer de volta o cliente que sumiu: o passo a passo pra identificar quem parou de aparecer na sua cadeira e chamar de novo — sem anúncio, indicação ou desconto.",
  robots: { index: false, follow: false },
  alternates: { canonical: "/cadeira-cheia" },
};

export default function CadeiraCheiaLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className={`${vollkorn.variable} ${montserrat.variable}`}>{children}</div>
  );
}
