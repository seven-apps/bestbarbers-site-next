import type { NextConfig } from "next";
import { redirecionamentosDeParceiro } from "./src/lib/links-de-parceiro";

const nextConfig: NextConfig = {
  images: {
    // Foto do parceiro criado pelo time no dashboard (/p/<slug>, 11/Nov/26): servida pelo OS, com a versão no caminho.
    remotePatterns: [
      { protocol: "https", hostname: "bbai.bestbarbers.app", pathname: "/api/parceiros-publico/foto/**" },
      // Só no `next dev`: o OS local (porta 3000) ou o ambiente de teste da tela (3099).
      ...(process.env.NODE_ENV === "development"
        ? [{ protocol: "http" as const, hostname: "localhost", pathname: "/api/parceiros-publico/foto/**" }]
        : []),
    ],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "origin-when-cross-origin" },
        ],
      },
    ];
  },
  async redirects() {
    return [
      // lp.bestbarbers.app serve o MESMO deploy do www e o Google indexou o espelho (7.715 impressões em 90 dias até
      // 21/Nov/26, em /parceiros?source=…). 308 para o www com o caminho e a query inteiros: link de parceiro com
      // ?source=/?origin=/?cupom= e anúncio antigo continuam atribuindo (SEO, 23/Nov/26).
      { source: "/:path*", has: [{ type: "host", value: "lp.bestbarbers.app" }], destination: "https://www.bestbarbers.app/:path*", permanent: true },
      { source: "/funcionalidades", destination: "/sistema-para-barbearia", permanent: true },
      { source: "/precos", destination: "/sistema-para-barbearia", permanent: true },
      { source: "/assinaturas", destination: "/clube-de-assinaturas", permanent: true },
      { source: "/agendamento", destination: "/agendamento-online", permanent: true },
      { source: "/nota-fiscal", destination: "/nota-fiscal-barbearia", permanent: true },
      { source: "/totem", destination: "/totem-autoatendimento", permanent: true },
      { source: "/financeiro", destination: "/gestao-financeira-barbearia", permanent: true },
      { source: "/comissoes", destination: "/gestao-comissoes-barbeiro", permanent: true },
      { source: "/app-proprio", destination: "/app-proprio-barbearia", permanent: true },
      // Link da bio do Instagram (André, 15/Set/26): a bio nunca muda, o destino troca aqui.
      // `?source=instabio` → originMap (useUtmParams) → origem 120004089 "Instagram - Link da bio".
      // TEMPORÁRIO de propósito: 308 fica em cache no celular e travaria o destino para sempre.
      { source: "/bio", destination: "/?source=instabio", permanent: false },
      // Links curtos de parceiro: bestbarbers.app/<parceiro> e /<parceiro>/<página> (lista e regra em src/lib/links-de-parceiro.ts).
      // Temporários pelo mesmo motivo do /bio. Inclui o /welker (31/Out/26) e o /caravelli (11/Nov/26), com o destino de sempre.
      ...redirecionamentosDeParceiro(),
    ];
  },
  async rewrites() {
    return [
      // /quero dos stories (26/Nov/26, src/lib/quero-stories.ts): o `?t=` escolhe a página estática do tema e o
      // navegador continua em /quero?… com a query inteira (origin, utm_*), que é o que a atribuição lê.
      // Lista FECHADA, igual às chaves de TEMAS_QUERO (quero-stories.test.ts confere). Sem `t` ou fora dela: `app`.
      { source: "/quero", has: [{ type: "query", key: "t", value: "(?<tema>app|ia|assinatura|nota|tudo)" }], destination: "/quero/:tema" },
      { source: "/quero", destination: "/quero/app" },
    ];
  },
};

export default nextConfig;
