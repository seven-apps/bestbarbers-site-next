/**
 * LINKS CURTOS DE PARCEIRO (desenho do André, 01/Dez/26): bestbarbers.app/<parceiro>/<página>.
 *
 *   bestbarbers.app/kaique/consultoria  →  /consultoria?source=kaique-alves&origin=120001128&odesc=Kaique%20Alves
 *   bestbarbers.app/kaique              →  a página padrão do parceiro, com o mesmo carimbo
 *
 * É só redirecionamento temporário (307, `permanent: false`): o celular não guarda o destino em cache, então trocar
 * a página padrão ou a lista vale no próximo deploy. Quem atribui é o `?origin=` (origem do parceiro no Ploomes),
 * que vence o `fbclid` colado pelo Instagram (`resolverOrigem`, src/hooks/useUtmParams.ts). O `source` mantém a foto
 * do herói da /parceiros e o `odesc` põe o nome do parceiro na Descrição da Campanha do card.
 *
 * Parceiro novo: 1 linha em PARCEIROS_DO_LINK, com a origem que ele já tem no Ploomes (o gerador do OS,
 * `os/public/js/data/parceiros-afiliados.js` no bestbarbers-ai, lista slug e origem de cada um).
 * Página nova: só entra em PAGINAS_DO_PARCEIRO se o formulário dela deixar a origem da URL vencer a origem fixa
 * da página (`utmMapping.originId ?? ORIGEM_DA_PAGINA`). Conferido nas 15 abaixo em 01/Dez/26.
 * O teste (`links-de-parceiro.test.ts`) trava: a página existe, o curto não colide com rota do site e o destino
 * credita o parceiro.
 */

/** Páginas que creditam o parceiro pelo `?origin=` (uma pasta de primeiro nível em src/app). */
export const PAGINAS_DO_PARCEIRO = [
  "consultoria",
  "parceiros",
  "clube",
  "curso-assinatura",
  "agente-ia-whatsapp",
  "calculadora-prejuizo",
  "calculadora-lucro-do-corte",
  "tabela-precificacao-clube",
  "do-zero-a-assinatura",
  "assinante-por-indicacao",
  "subir-preco-assinatura",
  "rodar-sem-voce",
  "vender-mais-pro-mesmo-cliente",
  "comissao-barbeiro-assinatura",
  "cadeira-cheia",
] as const;

export type PaginaDoParceiro = (typeof PAGINAS_DO_PARCEIRO)[number];

export interface ParceiroDoLink {
  /** O que vai no endereço: bestbarbers.app/<curto>. Minúsculas, sem acento. */
  curto: string;
  /** O `?source=` (o slug do gerador do OS; a /parceiros escolhe a foto do herói por ele). */
  source: string;
  /** A origem do parceiro no Ploomes (/Contacts@Origins). É o que credita o lead. */
  originId: number;
  /** O nome legível que vai para a Descrição da Campanha do card. */
  nome: string;
  /** Para onde vai o link sem página (bestbarbers.app/<curto>). */
  padrao: PaginaDoParceiro;
}

export const PARCEIROS_DO_LINK: readonly ParceiroDoLink[] = [
  // /welker (31/Out/26) e /caravelli (11/Nov/26) já circulavam apontando para a /parceiros: o destino não muda.
  { curto: "welker", source: "welker", originId: 120004199, nome: "Welker Mantalof (Welker Barbershop)", padrao: "parceiros" },
  { curto: "caravelli", source: "gustavo-caravelli", originId: 120004237, nome: "Gustavo Caravelli (Barbearia Premium)", padrao: "parceiros" },
  // Pedido da Ellen (01/Dez/26): divulgar a Consultoria Grátis.
  { curto: "kaique", source: "kaique-alves", originId: 120001128, nome: "Kaique Alves", padrao: "consultoria" },
  { curto: "vittor", source: "vittor-pallace", originId: 120004061, nome: "Vittor Manoel (Pallace Barbearia)", padrao: "consultoria" },
];

/** encodeURIComponent deixa ( ) ' ! * crus; no destino do redirect os parênteses viram padrão de rota, e o WhatsApp corta o link neles. */
export function codificarParaLink(texto: string): string {
  return encodeURIComponent(texto).replace(/[()'!*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function buscaDoParceiro(p: ParceiroDoLink): string {
  return `?source=${p.source}&origin=${p.originId}&odesc=${codificarParaLink(p.nome)}`;
}

export interface RedirecionamentoDeParceiro {
  source: string;
  destination: string;
  permanent: false;
}

/** Os redirecionamentos do next.config.ts: 2 por parceiro (o link sem página e o /<curto>/<página>). */
export function redirecionamentosDeParceiro(): RedirecionamentoDeParceiro[] {
  const paginas = PAGINAS_DO_PARCEIRO.join("|");
  return PARCEIROS_DO_LINK.flatMap((p) => [
    { source: `/${p.curto}`, destination: `/${p.padrao}${buscaDoParceiro(p)}`, permanent: false as const },
    { source: `/${p.curto}/:pagina(${paginas})`, destination: `/:pagina${buscaDoParceiro(p)}`, permanent: false as const },
  ]);
}
