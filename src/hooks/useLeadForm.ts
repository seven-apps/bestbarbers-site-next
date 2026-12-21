import { useState, useCallback, useEffect, useRef } from 'react';
import { usePhoneMask } from './usePhoneMask';
import { usePloomesAPI, type PloomesContactData } from './usePloomesAPI';
import { useWhatsAppRedirect } from './useWhatsAppRedirect';
import { useMetaPixel } from './useMetaPixel';
import { useUtmParams } from './useUtmParams';
import { criarCardRecadastro } from '@/lib/recadastro';
import {
  abrirConversaComLucas,
  cadastrarContatoNovo,
  caminhoDoLead,
  corpoDaNutricao,
  criarLeadNutricao,
  dealIdDoLucasNoRecadastro,
  linkDoAppWhatsAppLucas,
  linkDoWhatsAppLucas,
  mensagemDaPagina,
  numeroDoDesvio,
  pedeNutricaoNoRecadastro,
} from '@/lib/lead-nutricao';
import { DESVIO_DO_LUCAS, MENSAGEM_PADRAO_LUCAS, MENSAGENS_LUCAS, NUMERO_WHATSAPP_LUCAS } from '@/content/lucas-whatsapp';
import { cupomDaUrl, mensagemLucasDoCupom } from '@/lib/cupom-parceiro';
import { MSG_EMAIL_OBRIGATORIO, validarEmailOpcional } from '@/lib/form-passo1';
import { montarCadastroConcluido, type CadastroConcluido, type CaminhoFeito } from '@/lib/cadastro-concluido';
import { calcularScoreV3, interesseLegado, temEquipe } from '@/lib/lead-score';
import { MSG_EQUIPE, MSG_QUANDO } from '@/lib/qualificacao';
import { portaDoLead } from '@/lib/tracking/porta';
import { varianteVista } from '@/lib/ab-clube';
import { abPaginaDaJanela } from '@/lib/ab-pagina';
import { corpoDaReserva, desfechoDaFalha, motivoBarradoNoCanal, reservarLead } from '@/lib/lead-reserva';
import { CAMPO_ISCA, motivoDeRobo } from '@/lib/anti-robo';
import type { LeadAttribution } from '@/lib/lead-attribution';

export type { CadastroConcluido } from '@/lib/cadastro-concluido';

/**
 * FORMULÁRIO v3 — porta do lead (André e João, 27/Out/26; bestbarbers-ai/docs/operacional/porta-do-lead-v3-plano.md):
 * dono · WhatsApp · barbearia · equipe (1 toque) · quando quer começar (1 toque). O e-mail segue opcional (só o curso
 * exige). Faturamento, sistema e clube SAÍRAM da tela: os campos continuam no tipo porque páginas como o projeto do
 * clube pré-preenchem o clube pela situação da página, e quem preencher continua gravando no CRM. A ROTA do lead sai
 * do "quando": "Este mês" vai direto ao SDR; o resto vai ao WhatsApp do Lucas (lib/lead-nutricao.ts).
 *
 * Histórico — formulário ÚNICO de 8 perguntas (André, 14/Set/26): dono · WhatsApp · e-mail
 * (opcional) · barbearia · faturamento · sistema · clube · profissionais.
 *
 * `interestedTool` ("qual ferramenta mais te interessa") SAIU: a pergunta 7 (clube)
 * ocupa o lugar dela na pontuação e o `[Interesse: ...]` do CRM passa a ser derivado
 * por `interesseLegado(clubStatus)` — nenhum leitor legado quebra, e ninguém mais
 * responde duas vezes a mesma coisa.
 */
export interface FormData {
  barbershopName: string;
  ownerName: string;
  email: string;
  whatsapp: string;
  monthlyRevenue: string;
  /** Pergunta 8 — faixas novas ("Sou apenas eu", "2 profissionais", …). */
  employeeCount: string;
  /** Pergunta 7 — situação do clube de assinaturas. */
  clubStatus: string;
  /** Pergunta 6 — sistema usado hoje (lista fechada; "Utilizo outro" cobre o resto). */
  currentSystem: string;
  /** Formulário v3 — "Quando quer começar?" (`QUANDO_OPCOES`). Decide a rota do lead. */
  startWhen: string;
}

export interface UseLeadFormOptions {
  /**
   * Chamado depois do cadastro no Ploomes, com QUEM se cadastrou e POR ONDE o lead entrou
   * (`CadastroConcluido`). Quem passa `() => …` ignora o argumento.
   */
  onSuccess?: (cadastro: CadastroConcluido) => void;
  onError?: (error: Error) => void;
  redirectToWhatsApp?: boolean;
  /** ID de origem customizado para o Ploomes - sobrescreve o mapeamento de UTM */
  originId?: number;
  /** Descrição de origem customizada para o Ploomes - sobrescreve o mapeamento de UTM */
  originDesc?: string;
  /** Source identifier para BBAI API (atribuição em relatórios). Default: 'lp_v5' (retrocompat). */
  source?: string;
  /**
   * Marcador de TESTE de formulário (`lib/form-progressivo.ts`: `form_ctrl` / `form_prog`).
   * Vai no FIM do `leadEventId` — que o card guarda em `bb_lead_event_id` — e num campo
   * `formulario` do pixel e do dataLayer. Ausente (todas as páginas fora do teste) = o id
   * nasce exatamente como sempre nasceu.
   */
  marcadorEvento?: string;
  /**
   * Lead < 60 que foi para o Lucas (`lib/lead-nutricao.ts`): por padrão, no celular o WhatsApp
   * abre sozinho em ~2 s. `true` nas páginas que ENTREGAM algo depois do formulário (a tabela
   * que destrava, o guia na tela de obrigado): ali o lead ganha só o botão, sem sair da página.
   */
  lucasSoBotao?: boolean;
  /**
   * O formulário é do curso de assinatura. O curso tem chave própria no desvio ao Lucas (`DESVIO_DO_LUCAS.curso`,
   * ADR-038) e manda a marca `curso` ao OS, que confere a mesma chave do lado dele. Padrão `false`: o resto do site.
   */
  curso?: boolean;
  /**
   * E-mail OBRIGATÓRIO nesta página. Padrão `false`: em todo o site o e-mail continua opcional.
   * Só a página do curso de assinatura liga (o link do curso e os e-mails dependem dele).
   */
  emailObrigatorio?: boolean;
}

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    dataLayer: any[];
  }
}

/**
 * Hook principal para formulários de lead com integração completa
 * Combina máscara de telefone, envio para Ploomes e redirecionamento WhatsApp
 */
export const useLeadForm = (options: UseLeadFormOptions = {}) => {
  const {
    onSuccess,
    onError,
    redirectToWhatsApp = false,
    originId,
    originDesc,
    source = 'lp_v5',
    marcadorEvento,
    lucasSoBotao = false,
    curso = false,
    emailObrigatorio = false,
  } = options;

  const [formData, setFormData] = useState<FormData>({
    barbershopName: '',
    ownerName: '',
    email: '',
    whatsapp: '',
    monthlyRevenue: '',
    employeeCount: '',
    clubStatus: '',
    currentSystem: '',
    startWhen: ''
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isDedupChecking, setIsDedupChecking] = useState(false);
  // Cache do dedup pra evitar duplo round-trip no submit. `exists` não bloqueia mais
  // nada: decide entre criar contato novo (fluxo padrão) e criar card de recadastro.
  const dedupCacheRef = useRef<{ phone: string; exists: boolean } | null>(null);
  // ANTI-ROBÔ (21/Dez/26, src/lib/anti-robo.ts): quando o formulário abriu, para medir o envio rápido demais.
  const abertoEmRef = useRef<number | null>(null);
  useEffect(() => {
    abertoEmRef.current = Date.now();
  }, []);

  const { applyPhoneMask, isValidPhone } = usePhoneMask();
  const { submitLead, checkPhoneExists, buildAttribution, buildContactPayload } = usePloomesAPI({ originId, originDesc });
  const { redirectToWhatsApp: redirect } = useWhatsAppRedirect();
  // trackLead em todo submit válido (gate aberto — Operação 400) + trackQualifiedLead
  // adicional quando score >= 30 (preserva leitura de CPQL). trackCompleteRegistration
  // foi removido em 910a080 (gerava duplicação Meta vs Ploomes 50% inflado).
  // `trackNonCatalogEvent` (e não `trackCustomEvent`) para o LeadComEquipe: nome fora do
  // catálogo da Meta exige o verbo fbq('trackCustom'), e só ele tem o image pixel de
  // fallback com o MESMO eventID — sem essa segunda via o evento morre para quem usa
  // ad-blocker, justamente no evento que a célula B do A/B está comprando.
  const { trackLead, trackQualifiedLead, trackQualifiedLead60, trackNonCatalogEvent } = useMetaPixel();
  const { getUtmParams } = useUtmParams();

  // O Ploomes é a AUTORIDADE do "esse telefone já existe?". Desde 23/Jul/26 a resposta
  // não BARRA mais ninguém: telefone conhecido → card novo no contato existente
  // (recadastro), telefone novo → contato novo (fluxo padrão). A checagem na base do
  // produto (BBAI /api/leads/check) saiu junto: ela só existia para bloquear, e a
  // regra agora é "não existe no Ploomes → cria contato" (André, 23/Jul).
  // Falha aberto: erro/timeout vira exists=false e o lead entra pelo fluxo padrão.
  const resolveDedup = useCallback(async (rawPhone: string): Promise<{ exists: boolean }> => {
    return { exists: await checkPhoneExists(rawPhone) };
  }, [checkPhoneExists]);

  // Dedup non-blocking — roda quando whatsapp atinge 11+ digitos
  const runBackgroundDedup = useCallback(async (rawPhone: string) => {
    const phoneDigits = rawPhone.replace(/\D/g, '');
    if (phoneDigits.length < 11) return;
    if (dedupCacheRef.current?.phone === phoneDigits) return;

    setIsDedupChecking(true);
    try {
      const result = await resolveDedup(rawPhone);
      dedupCacheRef.current = { phone: phoneDigits, ...result };
    } catch {
      dedupCacheRef.current = { phone: phoneDigits, exists: false };
    } finally {
      setIsDedupChecking(false);
    }
  }, [resolveDedup]);

  const handleInputChange = useCallback((
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>
  ) => {
    const { name, value } = e.target;

    // Aplica máscara apenas no campo whatsapp
    if (name === 'whatsapp') {
      const maskedValue = applyPhoneMask(value);
      setFormData(prev => ({ ...prev, [name]: maskedValue }));
      // Dispara dedup em background quando o telefone fica completo
      void runBackgroundDedup(maskedValue);
    } else {
      setFormData(prev => ({ ...prev, [name]: value }));
    }

    // Limpa erro anterior se houver
    if (submitError) {
      setSubmitError(null);
    }
  }, [applyPhoneMask, submitError, runBackgroundDedup]);

  const validateForm = useCallback((): string | null => {
    if (!formData.barbershopName.trim()) {
      return 'Nome da barbearia é obrigatório';
    }
    if (!formData.ownerName.trim()) {
      return 'Nome do dono é obrigatório';
    }
    // E-mail tornou-se opcional (OP400 15/Jun): se preenchido, valida o formato;
    // se vazio, segue (canal de contato é o WhatsApp). Reduz fricção visita→lead.
    // A regra mora em lib/form-passo1 porque os formulários multi-step rodam a MESMA
    // validação já no avanço do passo 1, onde o campo de e-mail está na tela.
    if (emailObrigatorio && !formData.email.trim()) return MSG_EMAIL_OBRIGATORIO;
    const erroEmail = validarEmailOpcional(formData.email);
    if (erroEmail) return erroEmail;
    if (!formData.whatsapp.trim()) {
      return 'WhatsApp é obrigatório';
    }
    if (!isValidPhone(formData.whatsapp)) {
      return 'WhatsApp deve ter formato válido';
    }
    // Formulário v3 (27/Out/26): as DUAS perguntas de 1 toque são obrigatórias em todas as portas.
    // O "quando" decide a rota do lead; sem ele não há para onde mandar.
    if (!formData.employeeCount?.trim()) {
      return MSG_EQUIPE;
    }
    if (!formData.startWhen?.trim()) {
      return MSG_QUANDO;
    }
    return null;
  }, [formData, isValidPhone, emailObrigatorio]);

  const handleSubmit = useCallback(async (e?: React.FormEvent | React.MouseEvent) => {
    e?.preventDefault();

    const validationError = validateForm();
    if (validationError) {
      setSubmitError(validationError);
      return;
    }

    // ANTI-ROBÔ (src/lib/anti-robo.ts): robô vê o sucesso e nada sai daqui (sem card, curso, pixel nem reserva),
    // para não aprender a contornar. O formulário fica no estado de enviado.
    const iscaPreenchida = typeof document !== 'undefined'
      && Array.from(document.querySelectorAll<HTMLInputElement>(`input[name="${CAMPO_ISCA}"]`)).some((c) => c.value.trim() !== '');
    const motivoRobo = motivoDeRobo({
      dono: formData.ownerName,
      barbearia: formData.barbershopName,
      iscaPreenchida,
      msDesdeAbertura: abertoEmRef.current === null ? null : Date.now() - abertoEmRef.current,
    });
    if (motivoRobo) {
      console.warn(`[anti-robô] envio descartado (${motivoRobo}).`);
      // Campo-isca e pressa não foram medidos em lead real: o envio vai ao canal da reserva com título próprio, para
      // a dúvida ficar à vista (falha nunca calada). O nome aleatório (0 erro em 3.543 cards) não avisa ninguém.
      const barrado = motivoBarradoNoCanal(motivoRobo);
      if (barrado) {
        let utm: ReturnType<typeof getUtmParams> | undefined;
        try {
          utm = getUtmParams();
        } catch {
          utm = undefined;
        }
        void reservarLead(corpoDaReserva({
          formData,
          source,
          pagina: typeof window !== 'undefined' ? window.location.pathname : undefined,
          utm,
          barrado,
        }));
      }
      setSubmitError(null);
      setSubmitted(true);
      return;
    }

    // Bloqueia submit duplo imediatamente
    setIsSubmitting(true);
    setSubmitError(null);

    // RESERVA DO LEAD (dez/2026, src/lib/lead-reserva.ts): o `catch` precisa saber se o lead já
    // chegou ao CRM e com que id de evento e nota ele saiu, para não perder quem o Ploomes recusar.
    let cadastroNoCrm = false;
    let leadEventIdDaReserva: string | undefined;
    let notaDaReserva: number | null = null;

    try {
      // 1. Coleta de todos os campos e parâmetros
      const utmParams = getUtmParams();
      const phoneDigits = formData.whatsapp.replace(/\D/g, '');
      const initials = formData.ownerName.trim().split(/\s+/).map(n => n[0]).join('').toLowerCase();
      // O marcador do teste de formulário entra DEPOIS das iniciais: o pixel e a CAPI usam
      // esta mesma string (com os sufixos '-q', '-q60', '-eq'), então o par de dedup
      // continua casado, e o card passa a dizer qual formulário a pessoa preencheu.
      const leadEventId = `${Date.now()}-${initials}${marcadorEvento ? `-${marcadorEvento}` : ''}`;
      leadEventIdDaReserva = leadEventId;

      // 1.1. DEDUP — usa o resultado do background dedup se já checou este telefone;
      // senão consulta na hora (cobre quem cola o número e clica antes de terminar).
      // Não bloqueia mais: define QUAL caminho o cadastro segue no passo 4.
      // Falha aberto (exists=false) em erro/timeout → nunca trava um lead legítimo.
      const cachedDedup = dedupCacheRef.current;
      const dedup = cachedDedup?.phone === phoneDigits
        ? cachedDedup
        : await resolveDedup(formData.whatsapp);

      // 2. LEAD SCORE v3 (27/Out/26) — a fórmula vive em src/lib/lead-score.ts (com teste), não aqui:
      // "quando" (Este mês = 70, o piso do ICP) + equipe. Devolve `null` sem o "quando": ausência de
      // resposta NUNCA vira 0. O número vai no mesmo `bb_lead_score` e no mesmo `[SCORE: n]`.
      const leadScore = calcularScoreV3({
        quando: formData.startWhen,
        equipe: formData.employeeCount,
      });
      notaDaReserva = leadScore;
      // `[Interesse: ...]` do CRM e `interested_tool` das tags: traduzidos da pergunta 7.
      const interestedTool = interesseLegado(formData.clubStatus);

      // TEM EQUIPE? — a variável do A/B de set/26 (57,2% da fila paga é dono sozinho e vende
      // 0,36%; com 2+ profissionais vende 1,83%). Sai da RESPOSTA do formulário e de mais
      // nada: a regra exaustiva mora em src/lib/lead-score.ts (com teste), nunca aqui.
      const comEquipe = temEquipe(formData.employeeCount);

      // GATE DE SCORE POR CÉLULA — o registro das células que otimizam por QUALIDADE.
      //
      // Uma célula assim não pode treinar o algoritmo com volume não qualificado: nela o
      // 'Lead' só dispara acima do corte. Célula fora deste registro dispara Lead cru em
      // TODO submit — inclusive com score negativo — que é o comportamento das LPs
      // orgânicas e das células de volume, preservado tal como está.
      //
      // A chave é o CONJUNTO (url_tags manda publico={{adset.name}}), não a campanha: o
      // corte pertence à célula testada, não à verba que a hospeda — duas células na mesma
      // campanha podem otimizar cortes diferentes. Comparação EXATA, não substring: um
      // conjunto novo com nome parecido não deve herdar régua sem alguém decidir isso.
      //
      // Ao acrescentar uma célula aqui: o nome tem de bater LETRA POR LETRA com o do
      // conjunto na Meta. Se divergir, o gate não casa e a célula otimiza Lead cru sem
      // avisar — é o que o smoke test do dia do deploy existe para pegar (um lead de teste
      // com score entre 30 e 59 NÃO pode gerar 'Lead' na célula).
      const CELULAS_COM_CORTE: ReadonlyArray<{ conjunto: string; min: number; nota: string }> = [
        { conjunto: 'BROAD-ADV-Q60', min: 60, nota: 'SINAL-Q60 · set/26 · veredito 22/Set' },
        // LAB-Q60-ASSINATURA (15/Set/26, decisão do André): 6 vídeos de assinatura, R$300/d, o
        // conjunto otimiza Lead padrão e o site só dispara Lead com score >= 60. D14 = 29/Set.
        { conjunto: 'AMPLO-P1-M1-ADVANTAGE-Q60-ASSINATURA', min: 60, nota: 'LAB-Q60-ASSINATURA · set/26 · D14 29/Set' },
      ];
      const celula = CELULAS_COM_CORTE.find(
        (c) => c.conjunto.toUpperCase() === (utmParams.publico || '').trim().toUpperCase()
      );
      // Score ausente não satisfaz corte nenhum: a célula que otimiza por qualidade
      // exige a prova, e "sem resposta" não é prova. Fora das células com corte, o
      // comportamento é o de sempre (Lead cru em todo submit).
      const leadQualifica = leadScore !== null && leadScore >= 30;
      const leadQualifica60 = leadScore !== null && leadScore >= 60;
      const metaLeadFired = celula ? leadScore !== null && leadScore >= celula.min : true;

      // _fbp/_fbc são os cookies que a Meta usa para parear o evento do navegador com
      // o do servidor (CAPI/Stape). Sem eles a dedup depende só do event_id e pode contar 2×.
      const readCk = (n: string): string | undefined =>
        typeof document !== 'undefined'
          ? document.cookie.match(new RegExp('(?:^|; )' + n + '=([^;]*)'))?.[1]
          : undefined;
      const fbp = readCk('_fbp');
      const fbc = readCk('_fbc');

      // 3. DISPARO DATALAYER (Executado uma única vez após validação e coleta)
      if (typeof window !== 'undefined') {
        const nameParts = (formData.ownerName || '').trim().split(/\s+/);
        const firstName = nameParts[0]?.toLowerCase() || '';
        const lastName = nameParts.slice(1).join(' ').toLowerCase() || '';
        const phoneWithPlus = `+55${phoneDigits}`;
        const phoneWithoutPlus = `55${phoneDigits}`;

        window.dataLayer = window.dataLayer || [];
        window.dataLayer.push({
          event: 'form_submit', // Nome padrão solicitado anteriormente
          event_type: 'form_init', // Tag adicional para satisfazer a nomenclatura citada
          event_id: leadEventId,
          // Se o container server (Stape/GTM) re-emitir 'Lead' a partir deste push, ele
          // DEVE respeitar meta_lead_fired (false = Lead suprimido pelo gate da célula; re-emitir
          // criaria Lead sem par de dedup e furaria o gate) e usar fbp/fbc para o pareamento.
          meta_lead_fired: metaLeadFired,
          // Qual célula falou e qual corte ela impôs — sem isto o container vê o Lead
          // suprimido e não sabe por quê, e o gate só é auditável dentro do navegador.
          celula_publico: utmParams.publico || null,
          celula_score_min: celula?.min ?? null,
          // Terceira via de disparo: um container server que espelhe eventos para a Meta
          // precisa da MESMA decisão que o site tomou, não de uma regra própria relida de
          // `employee_count` — duas regras sobre a mesma string é como nasce a divergência
          // (e já houve dobra real por container, v12/layout.tsx:24-30, removida em 02/Jul).
          lead_com_equipe: comEquipe,
          user_data: {
            email: formData.email.toLowerCase().trim(),
            phone: phoneWithPlus,
            phone_meta: phoneWithoutPlus,
            first_name: firstName,
            last_name: lastName,
            fbp,
            fbc,
          },
          custom_parameters: {
            barbershop_name: formData.barbershopName,
            monthly_revenue: formData.monthlyRevenue,
            employee_count: formData.employeeCount,
            // `interested_tool` continua preenchido (derivado do clube) para nenhuma tag
            // do GTM que casa por essa chave parar de disparar na virada do formulário.
            interested_tool: interestedTool,
            club_status: formData.clubStatus,
            current_system: formData.currentSystem,
            // Formulário v3: o "quando" (decide a rota do lead).
            start_when: formData.startWhen,
            lead_score: leadScore,
            lp_version: source,
            // Braço do A/B de página (`lib/ab-clube.ts`), o mesmo que vai no `bb_lp_version`
            // e em todo evento do pixel; null fora das páginas em teste.
            variante: varianteVista(),
            // Braço do endereço fixo `/ir/<teste>` (`lib/ab-pagina.ts`), o mesmo rótulo do `bb_lp_version`; null fora dele.
            ab_pagina: abPaginaDaJanela(),
            // Braço do teste de formulário; null fora do teste.
            formulario: marcadorEvento ?? null,
          },
          utm_params: {
            source: utmParams.utm_source,
            medium: utmParams.utm_medium,
            campaign: utmParams.utm_campaign,
            content: utmParams.utm_content,
            term: utmParams.utm_term,
          }
        });
      }

      // 4. Integrações Externas (CRM e APIs)
      const ploomesData: PloomesContactData = {
        barbershopName: formData.barbershopName,
        ownerName: formData.ownerName || undefined,
        email: formData.email.toLowerCase().trim() || undefined,
        whatsapp: formData.whatsapp,
        monthlyRevenue: formData.monthlyRevenue || undefined,
        employeeCount: formData.employeeCount,
        clubStatus: formData.clubStatus || undefined,
        currentSystem: formData.currentSystem || undefined,
        startWhen: formData.startWhen || undefined,
        // `undefined` = a LP não calculou score → o campo do CRM fica VAZIO, nunca 0.
        leadScore: leadScore ?? undefined,
        leadEventId,
      };
      // Três caminhos (src/lib/lead-nutricao.ts): telefone conhecido → recadastro; contato novo
      // que NÃO marcou "Este mês" → tenta o Lucas (porta do lead v3, 27/Out/26; o OS passa ao SDR
      // quem não escrever em 5 min); "Este mês" → o caminho de sempre, direto ao rodízio do SDR.
      // Desvio desligado (ADR-038, 06/Nov/26: o lead do site está desligado; o curso tem a chave dele) = número vazio:
      // todo lead segue o caminho do "Este mês", na Qualificação, e a tela do WhatsApp do Lucas não abre.
      const numeroLucas = numeroDoDesvio({ curso, numero: NUMERO_WHATSAPP_LUCAS, chave: DESVIO_DO_LUCAS });
      const caminho = caminhoDoLead({ telefoneExiste: dedup.exists, nota: leadScore, numeroLucas, quando: formData.startWhen });
      // Card criado no pipe de nutrição: o lead vai para o WhatsApp do Lucas no fim do submit.
      let dealIdLucas: number | null = null;
      // O que de fato rodou, para o `onSuccess` (`CadastroConcluido`): o curso inscreve com isso.
      let caminhoFeito: CaminhoFeito = 'sdr';
      let dealIdCadastro: number | null = null;
      let contactIdCadastro: number | null = null;
      if (caminho === 'recadastro') {
        // RECADASTRO (23/Jul/26): telefone já existe no Ploomes → em vez de barrar,
        // cria um card novo na Qualificação para o contato existente, com as mesmas
        // informações do fluxo padrão e o SDR do card anterior replicado. Marcado com
        // bb_lead_tipo=recadastro para não inflar a métrica de lead.
        const recadastro = await criarCardRecadastro({
          phone: formData.whatsapp,
          barbershopName: formData.barbershopName,
          atribuicao: buildAttribution(ploomesData),
          faturamento: formData.monthlyRevenue || undefined,
          colaboradores: formData.employeeCount || undefined,
          clube: formData.clubStatus || undefined,
          sistema: formData.currentSystem || undefined,
          quando: formData.startWhen || undefined,
          // Sem isto o e-mail digitado num recadastro morria no caminho (o contato já
          // existe, então ninguém escrevia o campo). O backend só PREENCHE contato sem
          // e-mail — nunca sobrescreve o que o CRM já tem.
          email: ploomesData.email,
          // Recadastro < 60 também vai ao Lucas (emenda de 10/Out/26 ao ADR-035): o OS decide o pipe.
          nutricao: pedeNutricaoNoRecadastro({ nota: leadScore, numeroLucas, quando: formData.startWhen }),
          curso,
        });

        if (!recadastro.ok) {
          // Backend fora/timeout: volta ao comportamento anterior à feature — o lead vê
          // a mensagem de sempre e nada é gravado pela metade. Nunca finge sucesso.
          setSubmitError('Já estamos em contato com este WhatsApp! Em breve um especialista te chama.');
          setIsSubmitting(false);
          return;
        }
        caminhoFeito = 'recadastro';
        dealIdCadastro = recadastro.dealId ?? null;
        contactIdCadastro = recadastro.contactId ?? null;
        // Card no pipe do Lucas: no fim do submit, o lead vai ao WhatsApp dele, como o contato novo < 60.
        dealIdLucas = dealIdDoLucasNoRecadastro(recadastro);
      } else {
        // `lucas` só vale com o card criado: qualquer falha da rota faz `submitLead`, o caminho
        // de hoje (contato pela chave do site → card na Qualificação → rodízio de SDR).
        const novo = await cadastrarContatoNovo(
          caminho,
          () =>
            criarLeadNutricao(
              corpoDaNutricao({
                contato: buildContactPayload(ploomesData),
                atribuicao: buildAttribution(ploomesData),
                // `lucas` só nasce com o "quando" respondido (nota v3 sempre numérica) ou nota < 60 (caminhoDoLead).
                nota: leadScore as number,
                quando: formData.startWhen || undefined,
                faturamento: formData.monthlyRevenue || undefined,
                colaboradores: formData.employeeCount || undefined,
                clube: formData.clubStatus || undefined,
                sistema: formData.currentSystem || undefined,
                curso,
              }),
            ),
          () => submitLead(ploomesData),
        );
        caminhoFeito = novo.caminho;
        dealIdCadastro = novo.dealId;
        contactIdCadastro = novo.contactId;
        dealIdLucas = novo.caminho === 'lucas' ? novo.dealId : null;
      }
      // Daqui para baixo o lead está no CRM: exceção que vier depois não chama a reserva.
      cadastroNoCrm = true;

      // 5. Meta Pixel + CAPI direta — dispara TAMBÉM no recadastro (André, 23/Jul/26):
      // o mesmo dono se cadastrando por outro conjunto/público é sinal legítimo de
      // perfil para o learning da campanha. Consequência assumida: a série de
      // pixel-lead sobe a partir de 23/Jul (antes o duplicado era barrado ANTES do
      // pixel) — o Ploomes separa via bb_lead_tipo, o pixel não separa.
      // GATE DE SCORE POR CÉLULA (ver CELULAS_COM_CORTE acima):
      // a célula registrada com corte 60 só dispara 'Lead' acima de 60; as demais
      // (orgânico, volume) disparam Lead cru em todo submit.
      // 'QualifiedLead' (>= 30) e 'QualifiedLead60' (>= 60) são MEDIÇÃO: disparam em
      // qualquer campanha, independentes do gate, e nunca são o evento otimizado fora
      // da célula que os declara.
      // CAPI direta → bbai.bestbarbers.app (bestbarbers-ai dashboard). Fire-and-forget.
      // Meta deduplica via event_id → Pixel + Stape + CAPI direta = 1 evento contado.
      // Porta do lead (plano §3.1): o link vence a página (`utm_content=p<porta>-…`),
      // senão a página do form. Vai no PIXEL e na CAPI com o MESMO eventId, para a
      // cópia do servidor carregar o parâmetro que os públicos por porta filtram.
      const portaLead = portaDoLead(
        typeof window !== 'undefined' ? window.location.pathname : '',
        utmParams.utm_content,
      );

      const capiUrl = process.env.NEXT_PUBLIC_BBAI_DASHBOARD_URL;
      // CONTRATO ATRAVESSANDO DOIS REPOSITÓRIOS: esta união literal tem de ser um subconjunto
      // de `EVENTOS_CAPI` em bestbarbers-ai/lib/integrations/meta-capi-eventos.ts:43-53. Nome
      // que a rota não conhece volta 400 — e o 400 é INVISÍVEL aqui (ver o if abaixo), com o
      // agravante de a falha ser assimétrica: o pixel do navegador entrega o evento do mesmo
      // jeito, então ele APARECE no Events Manager enquanto só a cópia do servidor some, com
      // as match keys (telefone, e-mail, fbc/fbp) junto. Foi o que aconteceu com o
      // QualifiedLead60. Por isso o contrato sobe no OS ANTES de o site disparar o nome novo.
      const sendCapiEvent = (
        eventName: 'Lead' | 'QualifiedLead' | 'QualifiedLead60' | 'LeadComEquipe',
        eventId: string,
      ): void => {
        if (!capiUrl) return;
        const nameParts = formData.ownerName.trim().split(/\s+/);
        fetch(`${capiUrl}/api/meta-capi/track`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          // `keepalive`: o envio sobrevive à saída da página. Sem ele, o lead < 60 que vai para
          // o WhatsApp do Lucas (ou qualquer navegação logo depois do submit) cancela o fetch e a
          // cópia do servidor some — o evento fica só no pixel, sem as match keys.
          keepalive: true,
          body: JSON.stringify({
            eventName,
            eventId,
            userData: {
              phone: phoneDigits,
              email: formData.email.toLowerCase().trim(),
              firstName: nameParts[0]?.toLowerCase() || undefined,
              lastName: nameParts.slice(1).join(' ').toLowerCase() || undefined,
              country: 'br',
              fbp,
              fbc,
            },
            // A rota EXIGE esta URL: a regra da conversão personalizada da Meta casa evento
            // + url, e sem `eventSourceUrl` a cópia do servidor não satisfaz a condição de
            // URL — metade dos eventos ficaria de fora da conversão que a célula B compra.
            eventSourceUrl: typeof window !== 'undefined' ? window.location.href : undefined,
            // `customData.porta` (1–4) é chave declarada no `customDataSchema` da rota
            // (bestbarbers-ai/lib/integrations/meta-capi-eventos.ts:69-97). CORRIGIDO em
            // 19/Set/26: o comentário antigo dizia que o schema é `.strict()`. Ele NÃO é —
            // é STRIP de propósito, então chave desconhecida é descartada em SILÊNCIO, sem
            // 400. Quem mandar um campo novo daqui sem declará-lo lá perde o campo só na
            // cópia do servidor e nunca fica sabendo. O que devolve 400 é `eventName` fora
            // do enum. Comentário errado sobre contrato faz estrago igual a código errado.
            ...(portaLead !== undefined && { customData: { porta: portaLead } }),
          }),
        })
          // `fetch` NÃO rejeita em HTTP 400 — ele RESOLVE. Sem este `if`, o `.catch` abaixo
          // nunca é acionado por resposta de erro e o 400 morre sem console, sem log, sem
          // nada (foi assim que o QualifiedLead60 passou meses com a CAPI muda). Continua
          // fire-and-forget: avisa, não trava o cadastro nem mostra erro para o lead.
          .then((res) => {
            if (!res.ok) {
              console.warn(`CAPI recusou "${eventName}" (HTTP ${res.status}) — o evento só foi pelo pixel, sem as match keys do servidor.`);
            }
          })
          .catch(() => {});
      };

      const pixelData = {
        content_name: 'BestBarbers Lead Form Submission',
        content_category: 'lead_generation',
        barbershop_name: formData.barbershopName,
        employee_count: formData.employeeCount,
        interested_tool: interestedTool,
        club_status: formData.clubStatus,
        current_system: formData.currentSystem,
        start_when: formData.startWhen,
        // Booleano ao lado do `employee_count` cru: torna o filtro do Events Manager trivial
        // e permite ler o A/B por SEGMENTO (quanto do 'Lead' de cada célula tinha equipe),
        // não só pela contagem do evento novo. Vai em TODOS os eventos, inclusive `false`.
        tem_equipe: comEquipe,
        ...(leadScore !== null && { lead_score: leadScore }),
        ...(utmParams.utm_content && { content_id: utmParams.utm_content }),
        ...(portaLead !== undefined && { porta: portaLead }),
        ...(marcadorEvento && { formulario: marcadorEvento }),
      };

      // Nas campanhas de ESCALA da Operação 400, a Meta passou a otimizar pelo evento
      // padrão 'Lead' (melhor modelado que custom conversion). Para não treinar o
      // algoritmo com volume não-qualificado, o 'Lead' dessas campanhas só dispara
      // quando score >= 30. Nas demais campanhas/LPs (VALIDACAO, orgânico, etc.) o
      // 'Lead' segue disparando em TODO submit (Lead cru) — preserva a semântica delas.
      // (isEscalaQualidade/leadQualifica/metaLeadFired computados antes do dataLayer.)
      const pixelPromises: Promise<void>[] = [];
      if (metaLeadFired) {
        pixelPromises.push(trackLead(pixelData, leadEventId));
        sendCapiEvent('Lead', leadEventId);
      }

      if (leadQualifica) {
        // Mesmo eventId com sufixo '-q' → dedup independente do Lead (Pixel + CAPI)
        pixelPromises.push(trackQualifiedLead(pixelData, `${leadEventId}-q`));
        sendCapiEvent('QualifiedLead', `${leadEventId}-q`);
      }

      // QualifiedLead60 — MEDIÇÃO, dispara em qualquer campanha assim que o score passa
      // de 60. É o evento que a SINAL-Q60 otimiza; nas demais células ele só constrói a
      // série histórica do corte (sem ela, não há linha de base para comparar em 22/Set).
      if (leadQualifica60) {
        pixelPromises.push(trackQualifiedLead60(pixelData, `${leadEventId}-q60`));
        sendCapiEvent('QualifiedLead60', `${leadEventId}-q60`);
      }

      // LeadComEquipe — o evento que a célula B do A/B de set/26 compra (conversão
      // personalizada sobre ele; a célula A compra o 'Lead' cru). Duas regras que não podem
      // ser afrouxadas depois sem invalidar o teste:
      //
      // 1. DISPARA PELA RESPOSTA, NUNCA PELA CÉLULA. Não há gate de `celula` aqui de
      //    propósito: se o evento só nascesse na célula B, os dois lados estariam medindo
      //    coisas diferentes e não haveria comparação nenhuma — a célula A precisa emitir a
      //    MESMA série para que a diferença observada seja o evento comprado, e só ele.
      // 2. SUFIXO NOVO ('-eq'). A Meta deduplica pelo par (event_name, event_id) dentro de
      //    48h; reaproveitar '-q' ou '-q60' faria a cópia do servidor ser descartada como
      //    duplicata e o evento chegaria sem telefone/e-mail/fbc — sem erro nenhum à vista.
      //
      // Série ANINHADA, como as outras: o mesmo envio pode gerar Lead + QualifiedLead +
      // QualifiedLead60 + LeadComEquipe (event_ids distintos, nenhuma infla a outra). Elas
      // não se comparam entre si — ver o aviso em useMetaPixel.ts:177-181.
      if (comEquipe) {
        pixelPromises.push(trackNonCatalogEvent('LeadComEquipe', pixelData, `${leadEventId}-eq`));
        sendCapiEvent('LeadComEquipe', `${leadEventId}-eq`);
      }

      await Promise.all(pixelPromises);

      // Marca como enviado com sucesso (mantém botão desabilitado durante redirect)
      setSubmitted(true);

      // Chama callback de sucesso se fornecido, com quem se cadastrou e por onde entrou.
      onSuccess?.(
        montarCadastroConcluido({
          formData,
          nota: leadScore,
          caminho: caminhoFeito,
          dealId: dealIdCadastro,
          contactId: contactIdCadastro,
          atribuicao: buildAttribution(ploomesData),
        }),
      );

      // Lead < 60 com card na nutrição: a tela do layout raiz (ConversaComLucas) leva ao
      // WhatsApp do Lucas. Vem depois do onSuccess para a página fazer o que já faz (destravar a
      // tabela, ir para a tela de obrigado) e a conversa aparecer por cima.
      if (dealIdLucas !== null) {
        // Quem chegou pelo cupom do parceiro (out/26) fala do cupom na 1ª mensagem: o Lucas já sabe da oferta.
        const busca = new URLSearchParams(window.location.search);
        const cupomDoLink = cupomDaUrl({ cupom: busca.get('cupom'), source: busca.get('source') });
        const mensagem = cupomDoLink
          ? mensagemLucasDoCupom(cupomDoLink)
          : mensagemDaPagina(window.location.pathname, MENSAGENS_LUCAS, MENSAGEM_PADRAO_LUCAS);
        abrirConversaComLucas({
          link: linkDoWhatsAppLucas(NUMERO_WHATSAPP_LUCAS, mensagem, dealIdLucas),
          appLink: linkDoAppWhatsAppLucas(NUMERO_WHATSAPP_LUCAS, mensagem, dealIdLucas),
          soBotao: lucasSoBotao,
        });
      } else if (redirectToWhatsApp) {
        // Redireciona para WhatsApp
        redirect();
      }

    } catch (error) {
      // RESERVA DO LEAD (dez/2026): de 10 a 11/12 o Ploomes recusou a chave e o lead que caía aqui se
      // perdia, com "Erro ao criar contato no Ploomes: 401 - …" na tela. Agora, exceção ANTES de o lead
      // chegar ao CRM manda os dados a /api/lead-reserva (canal do Discord, o time cria o card à mão).
      // A regra mora em src/lib/lead-reserva.ts (com teste); aqui só se pinta o estado.
      const falha = await desfechoDaFalha({
        cadastroNoCrm,
        erro: error,
        corpo: () => {
          let utm: ReturnType<typeof getUtmParams> | undefined;
          try {
            utm = getUtmParams();
          } catch {
            utm = undefined;
          }
          return corpoDaReserva({
            formData,
            source,
            pagina: typeof window !== 'undefined' ? window.location.pathname : undefined,
            utm,
            erro: error,
            leadEventId: leadEventIdDaReserva,
          });
        },
      });

      if (falha.desfecho === 'reservado') {
        // O MESMO estado de sucesso do caminho normal: a página faz o que já faz (tela de obrigado,
        // destravar a tabela, inscrever no curso). Duas coisas ficam de fora de propósito:
        // 1. pixel e CAPI: o lead ainda não está no CRM. O evento contaria um lead que a série do
        //    Ploomes não tem (a leitura de custo por lead compara as duas) e o card criado à mão nasce
        //    sem `bb_lead_event_id`, então o evento não casaria com ele;
        // 2. o WhatsApp do Lucas: ele exige o card da nutrição (dealId), que não existe aqui.
        // O `onSuccess` recebe `caminho: 'sdr'` sem card nem contato (no corpo da inscrição do curso os
        // dois são opcionais, lib/curso-api.ts). O redirecionamento ao WhatsApp comercial não depende de card.
        console.warn('[Lead] o cadastro no Ploomes falhou; o lead foi para a reserva (Discord).');
        setSubmitted(true);
        try {
          let atribuicao: LeadAttribution;
          try {
            atribuicao = buildAttribution({
              barbershopName: formData.barbershopName,
              whatsapp: formData.whatsapp,
              employeeCount: formData.employeeCount,
              startWhen: formData.startWhen || undefined,
              leadScore: notaDaReserva ?? undefined,
              leadEventId: leadEventIdDaReserva,
            });
          } catch {
            atribuicao = { originId: originId ?? null, originDesc: originDesc ?? null, fields: {} };
          }
          onSuccess?.(
            montarCadastroConcluido({
              formData,
              nota: notaDaReserva,
              caminho: 'sdr',
              dealId: null,
              contactId: null,
              atribuicao,
            }),
          );
          if (redirectToWhatsApp) redirect();
        } catch (erroDaPagina) {
          // O lead já está na reserva: erro da página depois disso não volta para a tela.
          console.error('[Lead] erro depois da reserva:', erroDaPagina);
        }
        return;
      }

      // 'falhou' → "Não conseguimos registrar agora…" (nunca o erro cru do Ploomes);
      // 'erro-depois-do-crm' → o tratamento de antes (o lead está no CRM; a exceção não é do Ploomes).
      setSubmitError(falha.mensagem);
      onError?.(error instanceof Error ? error : new Error(falha.mensagem));
    } finally {
      setIsSubmitting(false);
    }
  }, [
    formData,
    validateForm,
    onSuccess,
    onError,
    redirectToWhatsApp,
    redirect,
    trackLead,
    trackQualifiedLead,
    trackQualifiedLead60,
    trackNonCatalogEvent,
    getUtmParams,
    submitLead,
    buildAttribution,
    buildContactPayload,
    resolveDedup,
    source,
    marcadorEvento,
    lucasSoBotao,
    curso,
    originId,
    originDesc,
  ]);

  const resetForm = useCallback(() => {
    setFormData({
      barbershopName: '',
      ownerName: '',
      email: '',
      whatsapp: '',
      monthlyRevenue: '',
      employeeCount: '',
      clubStatus: '',
      currentSystem: '',
      startWhen: ''
    });
    setSubmitError(null);
  }, []);

  return {
    formData,
    isSubmitting,
    submitted,
    submitError,
    isDedupChecking,
    handleInputChange,
    handleSubmit,
    // Exposto para o passo 1 dos formulários multi-step conseguir avisar do e-mail
    // torto na tela em que o campo existe (handleInputChange limpa o aviso sozinho
    // assim que a pessoa digita de novo).
    setSubmitError,
    resetForm,
    validateForm,
    isValidPhone: () => isValidPhone(formData.whatsapp),
  };
};
