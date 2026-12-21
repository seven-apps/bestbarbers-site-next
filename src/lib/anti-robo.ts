/**
 * ANTI-ROBÔ dos formulários de lead (21/Dez/26).
 *
 * Por que existe: de 29/11 a 21/12 um robô preencheu 15 vezes o formulário de /curso-assinatura com nome e barbearia
 * de letras aleatórias ("YHXDzXrahfjWRpemoe"), telefone que não existe e e-mail de terceiro. Cada envio virou card na
 * Qualificação (o SDR perdia como "Dados inexistentes"), aluno do curso e e-mail do curso para o endereço de outra
 * pessoa. Medido no Ploomes: a regra de `textoAleatorio` pega os 15 e não marca nenhum dos 3.543 cards reais desde
 * set/26 (`bestbarbers-ai/_sandbox/leads-robo-curso/notes.md`).
 *
 * Três sinais, do mais medido ao mais genérico:
 * 1. dono E barbearia com cara de texto aleatório (os dois juntos: um nome só em CamelCase pode ser de gente);
 * 2. o campo-isca preenchido (`CampoIsca`, invisível para gente, visível para robô que preenche todo campo);
 * 3. envio rápido demais desde que o formulário abriu.
 *
 * Quem usa: src/hooks/useLeadForm.ts (descarta em silêncio: a tela mostra sucesso, nada vai ao CRM, ao curso nem ao
 * pixel), src/app/api/ploomes/route.ts e src/app/api/lead-reserva/route.ts (a mesma regra do lado do servidor).
 * Sem import de navegador: roda no cliente, no servidor e no `node --test`.
 */

/** O `name` do campo-isca. Neutro de propósito: o preenchimento automático do navegador não reconhece. */
export const CAMPO_ISCA = 'bb_contato_extra';

/** Abaixo disto, do formulário aberto ao envio, não é gente (contato + 2 perguntas de toque + botão). */
export const TEMPO_MINIMO_MS = 2_000;

/**
 * Texto de UMA palavra, só letras sem acento, 8 ou mais, com 2 ou mais trocas de minúscula para maiúscula no meio
 * ("VDuVRfopdKGIcAjnE"). Nome com espaço, acento, número ou uma maiúscula só ("Barbearia", "JoaoPedro") não entra.
 */
export function textoAleatorio(texto: unknown): boolean {
  if (typeof texto !== 'string') return false;
  const t = texto.trim();
  if (!/^[A-Za-z]{8,}$/.test(t)) return false;
  return (t.match(/[a-z][A-Z]/g) ?? []).length >= 2;
}

/** Dono E barbearia aleatórios: o padrão medido dos 15 envios do robô. */
export function nomesDeRobo(dono: unknown, barbearia: unknown): boolean {
  return textoAleatorio(dono) && textoAleatorio(barbearia);
}

export type MotivoRobo = 'nome-aleatorio' | 'campo-isca' | 'rapido-demais';

export interface SinaisDoEnvio {
  dono: unknown;
  barbearia: unknown;
  /** Algum campo-isca da página veio preenchido. */
  iscaPreenchida: boolean;
  /** Do formulário aberto ao envio; `null` quando não se sabe (não conta como rápido). */
  msDesdeAbertura: number | null;
}

/** O motivo para descartar o envio, ou `null` quando parece gente. */
export function motivoDeRobo(s: SinaisDoEnvio): MotivoRobo | null {
  if (nomesDeRobo(s.dono, s.barbearia)) return 'nome-aleatorio';
  if (s.iscaPreenchida) return 'campo-isca';
  if (s.msDesdeAbertura !== null && s.msDesdeAbertura >= 0 && s.msDesdeAbertura < TEMPO_MINIMO_MS) return 'rapido-demais';
  return null;
}
