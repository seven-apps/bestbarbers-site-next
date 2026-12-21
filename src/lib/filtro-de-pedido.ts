/**
 * FILTRO LEVE das rotas que o formulário do site chama (/api/ploomes e /api/lead-reserva): a origem do pedido
 * (Origin, ou Referer quando o navegador não manda Origin) e o limite de envios por IP.
 *
 * Barra robô distraído e clique repetido, não atacante: qualquer cliente fora do navegador forja os dois cabeçalhos,
 * e o limite vive na memória de cada instância da Vercel (não é compartilhado nem sobrevive a um cold start).
 *
 * Nasceu no /api/lead-reserva (11/Dez/26) e saiu dele em 21/Dez/26, quando o /api/ploomes passou a usar o mesmo
 * filtro: até ali ele aceitava pedido de qualquer origem e sem limite.
 */

/**
 * Origens aceitas: o site em produção, as prévias da Vercel DESTE projeto
 * (bestbarbers-site-next-<hash|git-branch>-bestbarbers.vercel.app) e o localhost do dev.
 * As exportações do Webflow (src/bestbarbers.webflow/) chamam o /api/ploomes de outro domínio, mas a rota nunca
 * respondeu CORS: o navegador já barrava esses pedidos antes deste filtro.
 */
const ORIGENS_FIXAS = new Set(['https://bestbarbers.app', 'https://www.bestbarbers.app']);
const ORIGEM_PREVIA = /^https:\/\/bestbarbers-site-next-[a-z0-9-]+-bestbarbers\.vercel\.app$/;
const ORIGEM_LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

interface ComCabecalhos {
  headers: Headers;
}

export function origemDoPedido(request: ComCabecalhos): string | null {
  const origin = request.headers.get('origin');
  if (origin) return origin;
  const referer = request.headers.get('referer');
  if (!referer) return null;
  try {
    return new URL(referer).origin;
  } catch {
    return null;
  }
}

export function origemPermitida(origem: string | null): boolean {
  if (!origem) return false;
  return ORIGENS_FIXAS.has(origem) || ORIGEM_PREVIA.test(origem) || ORIGEM_LOCAL.test(origem);
}

export function ipDoPedido(request: ComCabecalhos): string {
  const encaminhado = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return encaminhado || request.headers.get('x-real-ip')?.trim() || 'desconhecido';
}

/** Acima disto o mapa de IPs é varrido inteiro (as entradas vencidas saem). */
const MAX_IPS_NA_MEMORIA = 5_000;

/**
 * Um limite por IP: `limite` envios a cada `janelaMs`. Devolve a função que registra o envio e diz se o IP passou do
 * limite (o envio recusado não conta).
 */
export function criarLimitePorIp(limite: number, janelaMs: number): (ip: string, agora: number) => boolean {
  const enviosPorIp = new Map<string, number[]>();
  return (ip, agora) => {
    if (enviosPorIp.size > MAX_IPS_NA_MEMORIA) {
      for (const [chave, tempos] of enviosPorIp) {
        if (tempos.every((t) => agora - t >= janelaMs)) enviosPorIp.delete(chave);
      }
    }
    const recentes = (enviosPorIp.get(ip) ?? []).filter((t) => agora - t < janelaMs);
    if (recentes.length >= limite) {
      enviosPorIp.set(ip, recentes);
      return true;
    }
    recentes.push(agora);
    enviosPorIp.set(ip, recentes);
    return false;
  };
}
