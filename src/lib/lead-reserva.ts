/**
 * RESERVA DO LEAD — o que acontece quando o Ploomes recusa o cadastro (dez/2026).
 *
 * Por que existe: de 10/12 às 15h34 a 11/12 por volta das 14h49 o Ploomes recusou a chave (HTTP 401).
 * O formulário lançava exceção no passo do Ploomes, mostrava "Erro ao criar contato no Ploomes: 401 - …"
 * e o lead se perdia: nada ficava salvo em lugar nenhum (o dataLayer não é lido pelo GTM; pixel e CAPI
 * só disparam depois do Ploomes). Agora, qualquer falha antes de o lead chegar ao CRM manda os dados à
 * rota `/api/lead-reserva` (src/app/api/lead-reserva/route.ts), que posta num canal do Discord para o
 * time criar o card à mão. A pessoa vê a mesma tela de sucesso de um envio normal.
 *
 * Função pura, sem React e sem `@/`: é o que deixa o `node --test` (npm test) carregar o módulo.
 * O hook (`useLeadForm`) só orquestra: monta o corpo, chama `desfechoDaFalha` e pinta o estado.
 */

/** Rota interna da reserva (mesma origem do site). */
export const ROTA_RESERVA = "/api/lead-reserva";

/** A mensagem que a pessoa vê quando nem a reserva respondeu. Nunca o erro cru do Ploomes. */
export const MSG_RESERVA_FALHOU = "Não conseguimos registrar agora. Tente de novo em alguns minutos.";

/** O cliente desiste da reserva depois disto. A rota espera o Discord por 5 s; aqui sobra folga. */
export const TIMEOUT_RESERVA_MS = 8_000;

/** Tetos de cada campo. A rota aplica os MESMOS (importa daqui); o cliente corta antes para não mandar lixo. */
export const LIMITES_RESERVA = {
  ownerName: 120,
  barbershopName: 120,
  whatsapp: 30,
  employeeCount: 80,
  startWhen: 80,
  email: 200,
  clubStatus: 120,
  currentSystem: 120,
  source: 80,
  pagina: 200,
  utm: 200,
  erro: 300,
  leadEventId: 120,
} as const;

export interface UtmDaReserva {
  source?: string;
  medium?: string;
  campaign?: string;
  content?: string;
}

/** Corpo do POST em `/api/lead-reserva`. */
export interface CorpoReserva {
  ownerName: string;
  whatsapp: string;
  barbershopName: string;
  employeeCount: string;
  startWhen: string;
  email?: string;
  clubStatus?: string;
  currentSystem?: string;
  /** O `source` do formulário (o `lp_version` do dataLayer). */
  source?: string;
  /** Caminho da página (`location.pathname`): é o que o SDR reconhece. */
  pagina?: string;
  utm?: UtmDaReserva;
  /** Mensagem da falha, cortada em 300. */
  erro?: string;
  leadEventId?: string;
  /**
   * O anti-robô barrou o envio por uma regra que não foi medida em lead real (src/lib/anti-robo.ts). Vai ao canal
   * com título próprio para alguém olhar: se for gente, o card nasce à mão. O nome aleatório (medido) não vem aqui.
   */
  barrado?: MotivoBarradoNoCanal;
}

/** As regras do anti-robô que avisam no canal em vez de descartar calado. */
export const MOTIVOS_BARRADO_NO_CANAL = ["campo-isca", "rapido-demais"] as const;
export type MotivoBarradoNoCanal = (typeof MOTIVOS_BARRADO_NO_CANAL)[number];

export function motivoBarradoNoCanal(valor: unknown): MotivoBarradoNoCanal | undefined {
  return (MOTIVOS_BARRADO_NO_CANAL as readonly unknown[]).includes(valor) ? (valor as MotivoBarradoNoCanal) : undefined;
}

/** Corta em `max` caracteres; tudo que não é texto vira vazio. */
export function cortar(valor: unknown, max: number): string {
  return typeof valor === "string" ? valor.trim().slice(0, max) : "";
}

function opcional(valor: unknown, max: number): string | undefined {
  const v = cortar(valor, max);
  return v ? v : undefined;
}

/** Monta o corpo da reserva a partir do formulário. Campo vazio não vai; tudo sai cortado no teto. */
export function corpoDaReserva(input: {
  formData: {
    ownerName: string;
    whatsapp: string;
    barbershopName: string;
    employeeCount: string;
    startWhen: string;
    email: string;
    clubStatus: string;
    currentSystem: string;
  };
  source?: string;
  pagina?: string;
  utm?: { utm_source?: string | null; utm_medium?: string | null; utm_campaign?: string | null; utm_content?: string | null };
  erro?: unknown;
  leadEventId?: string;
  barrado?: unknown;
}): CorpoReserva {
  const L = LIMITES_RESERVA;
  const f = input.formData;
  const utm: UtmDaReserva = {};
  const u = input.utm ?? {};
  const s = opcional(u.utm_source, L.utm);
  const m = opcional(u.utm_medium, L.utm);
  const c = opcional(u.utm_campaign, L.utm);
  const ct = opcional(u.utm_content, L.utm);
  if (s) utm.source = s;
  if (m) utm.medium = m;
  if (c) utm.campaign = c;
  if (ct) utm.content = ct;

  const erro =
    input.erro instanceof Error ? input.erro.message : typeof input.erro === "string" ? input.erro : undefined;

  const corpo: CorpoReserva = {
    ownerName: cortar(f.ownerName, L.ownerName),
    whatsapp: cortar(f.whatsapp, L.whatsapp),
    barbershopName: cortar(f.barbershopName, L.barbershopName),
    employeeCount: cortar(f.employeeCount, L.employeeCount),
    startWhen: cortar(f.startWhen, L.startWhen),
  };
  const email = opcional(f.email.toLowerCase(), L.email);
  if (email) corpo.email = email;
  const clube = opcional(f.clubStatus, L.clubStatus);
  if (clube) corpo.clubStatus = clube;
  const sistema = opcional(f.currentSystem, L.currentSystem);
  if (sistema) corpo.currentSystem = sistema;
  const source = opcional(input.source, L.source);
  if (source) corpo.source = source;
  const pagina = opcional(input.pagina, L.pagina);
  if (pagina) corpo.pagina = pagina;
  if (Object.keys(utm).length > 0) corpo.utm = utm;
  const e = opcional(erro, L.erro);
  if (e) corpo.erro = e;
  const id = opcional(input.leadEventId, L.leadEventId);
  if (id) corpo.leadEventId = id;
  const barrado = motivoBarradoNoCanal(input.barrado);
  if (barrado) corpo.barrado = barrado;
  return corpo;
}

/**
 * POST na rota da reserva. NUNCA lança: `true` só com resposta 2xx. `keepalive` para o envio
 * sobreviver se a pessoa fechar a aba logo depois de clicar.
 */
export async function reservarLead(
  corpo: CorpoReserva,
  opcoes: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<boolean> {
  const fazerFetch = opcoes.fetch ?? fetch;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opcoes.timeoutMs ?? TIMEOUT_RESERVA_MS);
  try {
    const res = await fazerFetch(ROTA_RESERVA, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      signal: controller.signal,
      body: JSON.stringify(corpo),
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

/** O que o hook faz depois de uma exceção no envio. */
export type DesfechoDaFalha =
  /** A reserva recebeu o lead: a pessoa vê o sucesso de sempre, sem pixel nem CAPI. */
  | { desfecho: "reservado" }
  /** O lead não chegou a lugar nenhum: mensagem amigável, a pessoa tenta de novo. */
  | { desfecho: "falhou"; mensagem: string }
  /**
   * O lead JÁ está no CRM e a exceção veio depois (pixel, página, redirecionamento). Não chama a
   * reserva: ela avisaria "sem card" de um lead com card, e o SDR criaria um duplicado. Mantém o
   * tratamento de antes (a mensagem da exceção, que aqui nunca é do Ploomes).
   */
  | { desfecho: "erro-depois-do-crm"; mensagem: string };

/**
 * Decide o que fazer com a exceção do envio. `corpo` é preguiçoso: só é montado quando a reserva
 * vai ser chamada, e se montar falhar conta como reserva que falhou (nunca lança).
 */
export async function desfechoDaFalha(input: {
  cadastroNoCrm: boolean;
  erro: unknown;
  corpo: () => CorpoReserva;
  reservar?: (corpo: CorpoReserva) => Promise<boolean>;
}): Promise<DesfechoDaFalha> {
  if (input.cadastroNoCrm) {
    const mensagem = input.erro instanceof Error ? input.erro.message : "Erro desconhecido";
    return { desfecho: "erro-depois-do-crm", mensagem };
  }
  const reservar = input.reservar ?? ((c: CorpoReserva) => reservarLead(c));
  try {
    if (await reservar(input.corpo())) return { desfecho: "reservado" };
  } catch {
    // Montar o corpo ou chamar a reserva lançou: cai na mensagem amigável abaixo.
  }
  return { desfecho: "falhou", mensagem: MSG_RESERVA_FALHOU };
}
