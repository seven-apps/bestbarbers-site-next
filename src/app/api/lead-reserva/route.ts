import { NextRequest, NextResponse } from 'next/server';
import { LIMITES_RESERVA, cortar, motivoBarradoNoCanal, type MotivoBarradoNoCanal } from '../../../lib/lead-reserva.ts';
import { nomesDeRobo } from '../../../lib/anti-robo.ts';
import { criarLimitePorIp, ipDoPedido, origemDoPedido, origemPermitida } from '../../../lib/filtro-de-pedido.ts';

/**
 * RESERVA DO LEAD (dez/2026) — quando o Ploomes recusa o cadastro, o navegador manda o lead para cá
 * e esta rota posta num canal do Discord (env DISCORD_WEBHOOK_RESERVA_LEAD) para o time criar o card
 * à mão e chamar a pessoa. Nasceu do apagão de 10–11/12: o Ploomes recusou a chave por quase um dia
 * e todo lead do site se perdeu sem cópia em lugar nenhum.
 *
 * Quem chama: src/hooks/useLeadForm.ts, pelo `reservarLead` de src/lib/lead-reserva.ts, no `catch`
 * do envio (só quando o lead ainda não chegou ao CRM).
 *
 * Respostas: 200 reserva entregue (ou descartada em silêncio quando dono e barbearia têm cara de robô, ver
 * src/lib/anti-robo.ts) · 400 corpo inválido · 403 origem fora da lista · 429 limite por IP ·
 * 503 env ausente · 502 Discord fora (não-2xx ou 5 s sem resposta).
 *
 * FILTRO LEVE, de propósito (src/lib/filtro-de-pedido.ts): a origem e o limite por IP barram robô
 * distraído e clique repetido, não atacante. O que segura o estrago de verdade: o webhook só
 * escreve num canal, `allowed_mentions` vazio impede qualquer menção e o texto do usuário chega
 * neutralizado (sem markdown, crase nem @).
 *
 * LGPD: nenhum dado do lead vai para o console. Só o status do Discord.
 */

/** Tempo máximo de espera pelo Discord. */
const TIMEOUT_DISCORD_MS = 5_000;

/** Limite por IP: 5 envios a cada 10 minutos. */
const passouDoLimite = criarLimitePorIp(5, 10 * 60 * 1000);

/** Corpo maior que isto não é lead, é abuso. */
const MAX_CORPO_BYTES = 10_000;

/** O Discord recusa `content` acima de 2000 caracteres. */
const MAX_MENSAGEM = 1_990;

const ABERTURA = 'Lead do site sem card: o Ploomes recusou. Criar o card à mão e chamar.';

/** O anti-robô barrou por uma regra não medida em lead real: quase sempre é robô, e o canal deixa a dúvida à vista. */
const ABERTURA_BARRADO: Record<MotivoBarradoNoCanal, string> = {
  'campo-isca': 'Envio barrado como robô: preencheu o campo escondido. Se for gente, criar o card à mão e chamar.',
  'rapido-demais': 'Envio barrado como robô: enviado em menos de 2 segundos. Se for gente, criar o card à mão e chamar.',
};

interface Reserva {
  ownerName: string;
  whatsapp: string;
  digitos: string;
  barbershopName: string;
  employeeCount: string;
  startWhen: string;
  email: string;
  clubStatus: string;
  currentSystem: string;
  source: string;
  pagina: string;
  utm: { source: string; medium: string; campaign: string; content: string };
  erro: string;
  leadEventId: string;
  barrado?: MotivoBarradoNoCanal;
}

/** Valida e corta. `null` = inválido (400). */
function validar(corpo: unknown): Reserva | null {
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) return null;
  const c = corpo as Record<string, unknown>;
  const L = LIMITES_RESERVA;

  const nome = typeof c.ownerName === 'string' ? c.ownerName.trim() : '';
  const barbearia = typeof c.barbershopName === 'string' ? c.barbershopName.trim() : '';
  if (!nome || nome.length > L.ownerName) return null;
  if (!barbearia || barbearia.length > L.barbershopName) return null;

  const whatsapp = typeof c.whatsapp === 'string' ? c.whatsapp.trim() : '';
  const digitos = whatsapp.replace(/\D/g, '');
  if (digitos.length < 10 || digitos.length > 13 || whatsapp.length > L.whatsapp) return null;

  const u = c.utm && typeof c.utm === 'object' && !Array.isArray(c.utm) ? (c.utm as Record<string, unknown>) : {};
  // Aceita `source` ou `lp_version` (o nome que o dataLayer usa para a mesma coisa).
  const source = cortar(c.source, L.source) || cortar(c.lp_version, L.source);

  return {
    ownerName: nome,
    whatsapp,
    digitos,
    barbershopName: barbearia,
    employeeCount: cortar(c.employeeCount, L.employeeCount),
    startWhen: cortar(c.startWhen, L.startWhen),
    email: cortar(c.email, L.email),
    clubStatus: cortar(c.clubStatus, L.clubStatus),
    currentSystem: cortar(c.currentSystem, L.currentSystem),
    source,
    pagina: cortar(c.pagina, L.pagina),
    utm: {
      source: cortar(u.source, L.utm),
      medium: cortar(u.medium, L.utm),
      campaign: cortar(u.campaign, L.utm),
      content: cortar(u.content, L.utm),
    },
    erro: cortar(c.erro, L.erro),
    leadEventId: cortar(c.leadEventId, L.leadEventId),
    barrado: motivoBarradoNoCanal(c.barrado),
  };
}

/**
 * Texto do usuário no Discord: uma linha só, sem markdown, sem crase e sem menção.
 * Quebra de linha vira espaço (ninguém abre título ou citação), crase vira aspa simples, os
 * caracteres de markdown ganham barra invertida e o @ ganha um espaço de largura zero depois dele.
 */
function neutralizar(texto: string): string {
  return texto
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/`/g, "'")
    .replace(/([\\*_~|>#<\[\]()-])/g, '\\$1')
    .replace(/@/g, '@​')
    .trim();
}

/**
 * E-mail com formato válido vai entre crases NOSSAS (o usuário não tem crase: `neutralizar` troca)
 * e sem o espaço invisível depois do @, senão o SDR copia um endereço quebrado para o CRM. Dentro da
 * crase o Discord não lê markdown nem menção. Formato estranho (ou que imite @everyone/@here) é
 * neutralizado como qualquer outro texto.
 */
function emailNoDiscord(email: string): string {
  const valido = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email);
  if (valido && !/@(everyone|here)/i.test(email)) return `\`${email}\``;
  return neutralizar(email);
}

/** wa.me com DDI: número de até 11 dígitos é nacional (ganha o 55); 12 ou 13 já vêm com ele. */
function linkDoWhatsApp(digitos: string): string {
  return `https://wa.me/${digitos.length <= 11 ? `55${digitos}` : digitos}`;
}

function horaBrt(agora: Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(agora);
}

function mensagemDoDiscord(r: Reserva, agora: Date): string {
  const vazio = '(não informado)';
  const campo = (valor: string) => (valor ? neutralizar(valor) : vazio);
  const utms = (['source', 'medium', 'campaign', 'content'] as const)
    .filter((k) => r.utm[k])
    .map((k) => `${k}=${neutralizar(r.utm[k])}`)
    .join(' · ');
  const pagina = [r.pagina, r.source].filter(Boolean).map(neutralizar).join(' · ');

  const linhas = [
    `**${r.barrado ? ABERTURA_BARRADO[r.barrado] : ABERTURA}**`,
    `Nome: ${campo(r.ownerName)}`,
    // O link é montado só com dígitos: nada do usuário entra cru na URL.
    `WhatsApp: ${neutralizar(r.whatsapp)} · ${linkDoWhatsApp(r.digitos)}`,
    `Barbearia: ${campo(r.barbershopName)}`,
    `Equipe: ${campo(r.employeeCount)}`,
    `Quando quer começar: ${campo(r.startWhen)}`,
    `E-mail: ${r.email ? emailNoDiscord(r.email) : vazio}`,
    ...(r.clubStatus ? [`Clube: ${neutralizar(r.clubStatus)}`] : []),
    ...(r.currentSystem ? [`Sistema: ${neutralizar(r.currentSystem)}`] : []),
    `Página: ${pagina || vazio}`,
    `UTMs: ${utms || '(sem UTM)'}`,
    `Erro: ${campo(r.erro)}`,
    ...(r.leadEventId ? [`Evento: ${neutralizar(r.leadEventId)}`] : []),
    `Hora: ${horaBrt(agora)} (BRT)`,
  ];
  const texto = linhas.join('\n');
  return texto.length <= MAX_MENSAGEM ? texto : `${texto.slice(0, MAX_MENSAGEM - 1)}…`;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!origemPermitida(origemDoPedido(request))) {
    return NextResponse.json({ error: 'Origem não permitida.' }, { status: 403 });
  }

  if (passouDoLimite(ipDoPedido(request), Date.now())) {
    return NextResponse.json({ error: 'Muitos envios. Tente de novo em alguns minutos.' }, { status: 429 });
  }

  let corpo: unknown;
  try {
    const texto = await request.text();
    if (texto.length > MAX_CORPO_BYTES) {
      return NextResponse.json({ error: 'Corpo grande demais.' }, { status: 400 });
    }
    corpo = JSON.parse(texto);
  } catch {
    return NextResponse.json({ error: 'Corpo da requisição não é JSON válido.' }, { status: 400 });
  }

  const reserva = validar(corpo);
  if (!reserva) {
    return NextResponse.json(
      { error: 'Dados inválidos: nome, barbearia (até 120 caracteres) e WhatsApp (10 a 13 dígitos) são obrigatórios.' },
      { status: 400 },
    );
  }

  // Robô (src/lib/anti-robo.ts): a resposta é a do sucesso, para ele não aprender a contornar, e nada vai ao canal.
  if (nomesDeRobo(reserva.ownerName, reserva.barbershopName)) {
    console.log('[lead-reserva] envio descartado: dono e barbearia com cara de robô.');
    return NextResponse.json({ ok: true });
  }

  const webhook = process.env.DISCORD_WEBHOOK_RESERVA_LEAD;
  if (!webhook) {
    console.error('[lead-reserva] DISCORD_WEBHOOK_RESERVA_LEAD não definida: a reserva não foi entregue.');
    return NextResponse.json({ error: 'Configuração ausente no servidor.' }, { status: 503 });
  }

  try {
    const res = await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: mensagemDoDiscord(reserva, new Date()),
        // Vazio: nenhuma menção dispara, nem a que escapar da neutralização.
        allowed_mentions: { parse: [] },
      }),
      signal: AbortSignal.timeout(TIMEOUT_DISCORD_MS),
    });
    if (!res.ok) {
      console.error(`[lead-reserva] o Discord respondeu HTTP ${res.status}: a reserva não foi entregue.`);
      return NextResponse.json({ error: 'O canal da reserva não respondeu.' }, { status: 502 });
    }
    console.log(`[lead-reserva] reserva entregue (HTTP ${res.status}).`);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const motivo = err instanceof Error ? err.name : 'erro';
    console.error(`[lead-reserva] o Discord não respondeu (${motivo}): a reserva não foi entregue.`);
    return NextResponse.json({ error: 'O canal da reserva não respondeu.' }, { status: 502 });
  }
}
