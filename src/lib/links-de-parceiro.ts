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
  // Canal, não parceiro (pedido da Hellen, 01/Dez/26): post e story do Instagram orgânico. Origem 40210374
  // "Instagram - Orgânico" no Ploomes. O source NÃO pode ser "instagram" nem "ig": são apelidos do anúncio Meta
  // (META_SOURCE_ALIASES em useUtmParams.ts); o `?origin=` vence mesmo assim, mas o source fica sem ambiguidade.
  { curto: "instagram-organico", source: "instagram-organico", originId: 40210374, nome: "Instagram - Orgânico", padrao: "consultoria" },
  // Pedido da Hellen (01/Dez/26): divulgar a Consultoria Grátis.
  { curto: "kaique", source: "kaique-alves", originId: 120001128, nome: "Kaique Alves", padrao: "consultoria" },
  { curto: "vittor", source: "vittor-pallace", originId: 120004061, nome: "Vittor Manoel (Pallace Barbearia)", padrao: "consultoria" },
  // Os demais parceiros do gerador do OS (01/Dez/26, lista para a Hellen): o curto é o slug do OS, que já é único.
  // Fora: as origens de evento de quem já tem a principal (gilberto-barber-pro, james-imersao).
  { curto: "araujo-salviano", source: "araujo-salviano", originId: 120001037, nome: "Araújo Salviano", padrao: "consultoria" },
  { curto: "billy", source: "billy", originId: 120001376, nome: "Billy Tribos", padrao: "consultoria" },
  { curto: "bruno-estevao", source: "bruno-estevao", originId: 120001038, nome: "Bruno Estêvão", padrao: "consultoria" },
  { curto: "clube-do-sam", source: "clube-do-sam", originId: 40210171, nome: "Samuel (Clube do Sam)", padrao: "consultoria" },
  { curto: "david-champs", source: "david-champs", originId: 120001224, nome: "David Champs", padrao: "consultoria" },
  { curto: "edson-lapa", source: "edson-lapa", originId: 120000870, nome: "Edson Lapa (Club Barbearia)", padrao: "consultoria" },
  { curto: "gabriel-gordovisk", source: "gabriel-gordovisk", originId: 120000841, nome: "Gabriel Gordovisk", padrao: "consultoria" },
  { curto: "gabriel-reis", source: "gabriel-reis", originId: 120003825, nome: "Gabriel Reis (Reis Barbearia)", padrao: "consultoria" },
  { curto: "gilberto", source: "gilberto", originId: 120001428, nome: "Gilberto", padrao: "consultoria" },
  { curto: "gladstone", source: "gladstone", originId: 120001225, nome: "Gladstone", padrao: "consultoria" },
  { curto: "henrique-daniels", source: "henrique-daniels", originId: 120000378, nome: "Henrique Daniels", padrao: "consultoria" },
  { curto: "henrique-santos", source: "henrique-santos", originId: 120004148, nome: "Henrique Santos (STB Barbearia)", padrao: "consultoria" },
  { curto: "igor-bezerra", source: "igor-bezerra", originId: 120001060, nome: "Igor Bezerra", padrao: "consultoria" },
  { curto: "infoss", source: "infoss", originId: 40215699, nome: "Infoss", padrao: "consultoria" },
  { curto: "isaac-arts", source: "isaac-arts", originId: 120000462, nome: "Isaac Arts", padrao: "consultoria" },
  { curto: "james", source: "james", originId: 40212359, nome: "James", padrao: "consultoria" },
  { curto: "jefferson-aux", source: "jefferson-aux", originId: 120004060, nome: "Jefferson Xavier (AUX Barbearia)", padrao: "consultoria" },
  { curto: "joao-contador", source: "joao-contador", originId: 40210187, nome: "João Souza (Contador)", padrao: "consultoria" },
  { curto: "joao-seletto", source: "joao-seletto", originId: 40214765, nome: "João Seletto", padrao: "consultoria" },
  { curto: "jorgin", source: "jorgin", originId: 120001454, nome: "Jorgin", padrao: "consultoria" },
  { curto: "kaleo", source: "kaleo", originId: 120000944, nome: "Kaleo", padrao: "consultoria" },
  { curto: "lucas-start", source: "lucas-start", originId: 120004062, nome: "Lucas Alexandre (Start Barbearia)", padrao: "consultoria" },
  { curto: "matheus-contador", source: "matheus-contador", originId: 120000463, nome: "Matheus (Contador)", padrao: "consultoria" },
  { curto: "matheus-dezembro", source: "matheus-dezembro", originId: 40213475, nome: "Matheus (dezembro)", padrao: "consultoria" },
  { curto: "maurilio-sr-bigode", source: "maurilio-sr-bigode", originId: 120000869, nome: "Maurilio (Sr. Bigode)", padrao: "consultoria" },
  { curto: "mauro-elegance", source: "mauro-elegance", originId: 120003786, nome: "Mauro (Elegance Barbearia)", padrao: "consultoria" },
  { curto: "octos", source: "octos", originId: 40214626, nome: "Pedro Octos", padrao: "consultoria" },
  { curto: "ottoni", source: "ottoni", originId: 120003647, nome: "Ottoni", padrao: "consultoria" },
  { curto: "rafael-guapo", source: "rafael-guapo", originId: 120003783, nome: "Rafael Guapo", padrao: "consultoria" },
  { curto: "rayslander", source: "rayslander", originId: 40213234, nome: "Rayslander", padrao: "consultoria" },
  { curto: "robson-contador", source: "robson-contador", originId: 40211158, nome: "Robson Rafael (Contador)", padrao: "consultoria" },
  { curto: "santiago", source: "santiago", originId: 120000842, nome: "Santiago", padrao: "consultoria" },
  { curto: "thais-dantunes", source: "thais-dantunes", originId: 40215957, nome: "Thais D'Antunes", padrao: "consultoria" },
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
