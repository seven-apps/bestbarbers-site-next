import { useCallback } from 'react';
import { useUtmParams } from './useUtmParams';
import {
  PLOOMES_CONTACT_FIELDS,
  PLOOMES_CONTACT_INT_FIELDS,
  PLOOMES_CONTACT_OPTION_FIELDS,
  PLOOMES_LEGACY_FIELDS,
  PLOOMES_OPCOES_CLUBE,
  PLOOMES_OPCOES_SISTEMA,
  PLOOMES_OPCOES_QUANDO,
} from '@/lib/ploomes-fields';
import { buildLeadAttribution, type LeadAttribution } from '@/lib/lead-attribution';
import { idDoContatoCriado } from '@/lib/cadastro-concluido';

export interface PloomesContactData {
  barbershopName: string;
  ownerName?: string;
  email?: string;
  whatsapp: string;
  monthlyRevenue?: string;
  employeeCount: string;
  /** Pergunta 7 — situação do clube. Também é a origem do `[Interesse: ...]` legado. */
  clubStatus?: string;
  /** Pergunta 6 — sistema usado hoje. */
  currentSystem?: string;
  /** Formulário v3 (27/Out/26) — "Quando quer começar?" → `bb_quando` (opção) e `[QUANDO: …]` na descrição. */
  startWhen?: string;
  leadScore?: number;
  /** Meta CAPI / Pixel event ID compartilhado entre browser e server (deduplicação) */
  leadEventId?: string;
  /**
   * Trecho da página na Descrição da Campanha, logo depois dos prefixos `[SCORE]`/`[QUANDO]`/`[CUPOM]` e antes da
   * atribuição: o campo corta em 250 caracteres (medido em 07/Nov/26), e a atribuição inteira já vive nos campos bb_*.
   * A consultoria manda `[Consultoria] Trava: … · Faturamento: … · Meta: …`.
   */
  descricaoExtra?: string;
  /** Sobrescreve o `bb_lp_version` tirado do caminho da página (ex.: `consultoria-v2-texto`). */
  lpVersion?: string;
}

export interface PloomesAPIResponse {
  value: Array<{
    Id: number;
    [key: string]: string | number | boolean | null | undefined;
  }>;
}

export interface UsePloomesAPIOptions {
  /** ID de origem customizado - se fornecido, sobrescreve o mapeamento de UTM */
  originId?: number;
  /** Descrição de origem customizada - se fornecido, sobrescreve o mapeamento de UTM */
  originDesc?: string;
}

/** Põe o trecho da página depois dos prefixos entre colchetes do começo da descrição e antes do resto. */
export function comTrechoDaPagina(descricao: string | null, trecho: string): string {
  const [, prefixos = '', resto = ''] = (descricao ?? '').match(/^((?:\[[^\]]*\]\s*)*)([\s\S]*)$/) ?? [];
  return [prefixos.trim(), trecho, resto.trim()].filter(Boolean).join(' ');
}

/**
 * Hook para integração com a API do Ploomes CRM.
 *
 * SEGURANÇA: o navegador NÃO fala direto com a API do Ploomes. A chave da API vivia escrita
 * aqui e ia no bundle público. Todas as chamadas passam pelo route handler interno
 * /api/ploomes (src/app/api/ploomes/route.ts), que lê a chave de process.env.PLOOMES_API_KEY
 * no servidor e faz o forward transparente (mesmo payload, mesmo status e mesmo corpo de
 * resposta do Ploomes), por isso quem chama segue lendo `value[0].Id`.
 *
 * @param options - Opções para customizar o originId e originDesc
 */
export const usePloomesAPI = (options: UsePloomesAPIOptions = {}) => {
  const { originId: customOriginId, originDesc: customOriginDesc } = options;
  const { getUtmParams, getOriginMapping } = useUtmParams();

  /**
   * DÍVIDA DE SEGURANÇA — chamada já passou pela rota (dez/2026).
   *
   * Até 11/Dez/26 a chave do Ploomes ficava escrita aqui e ia no bundle público de toda LP que usa
   * o hook. Em 10/Dez/26 às 15h34 o Ploomes passou a recusar essa chave (HTTP 401) e todo
   * formulário do site parou de criar lead. A troca pelo proxy foi feita (é o revert do 5983f85,
   * que em 31/Ago devolveu a chamada direta porque a env não existia na Vercel e a captação ficou
   * 3 dias em zero).
   *
   * A dívida só FECHA quando: (1) PLOOMES_API_KEY (chave NOVA, sem prefixo NEXT_PUBLIC) existir em
   * Production na Vercel ANTES do deploy; (2) POST /api/ploomes {action:'checkPhone'} responder
   * 200 em produção; (3) a chave velha estiver revogada no Ploomes. Nunca volte a pôr a chave
   * aqui: sem a env, a rota responde 500 "Configuração ausente" — o conserto é setar a env, não
   * reverter. O teste src/lib/ploomes-sem-chave-no-client.test.ts barra a volta.
   */
  const PLOOMES_PROXY_URL = '/api/ploomes';

  /**
   * Atribuição do cadastro (origem, descrição da campanha, campos bb_*) resolvida pela
   * fonte única src/lib/lead-attribution.ts — o MESMO payload alimenta o contato novo
   * (aqui) e o card de recadastro (src/lib/recadastro.ts). Exposto porque o form
   * precisa dele para o recadastro sem re-montar nada.
   */
  const buildAttribution = useCallback((data: PloomesContactData): LeadAttribution => {
    const utmParams = getUtmParams();
    const utmMapping = getOriginMapping(utmParams);
    const atribuicao = buildLeadAttribution({
      utmParams,
      originId: customOriginId ?? utmMapping.originId,
      originDesc: customOriginDesc ?? utmMapping.originDesc,
      leadScore: data.leadScore,
      leadEventId: data.leadEventId,
      quando: data.startWhen,
    });
    if (data.lpVersion) atribuicao.fields = { ...atribuicao.fields, bb_lp_version: data.lpVersion };
    if (data.descricaoExtra) atribuicao.originDesc = comTrechoDaPagina(atribuicao.originDesc, data.descricaoExtra);
    return atribuicao;
  }, [getUtmParams, getOriginMapping, customOriginId, customOriginDesc]);

  /**
   * Corpo do POST /Contacts. Separado do envio porque o lead < 60 manda o MESMO contato para
   * a rota da nutrição no OS (src/lib/lead-nutricao.ts), que só troca quem cria.
   */
  const buildContactPayload = useCallback((data: PloomesContactData) => {
    const { originId, originDesc, fields, leadScore } = buildAttribution(data);

    // Campos estruturados bb_* (criados abr/2026 + mai/2026). FieldKeys ficam em
    // src/lib/ploomes-fields.ts (single source). A automação Ploomes espelha esses
    // campos para o Deal criado a partir do Contact.
    // O FieldKey legacy contact_2D7EF0B1... é mantido como resumo legível para SDR.
    const bbProps: Array<{ FieldKey: string; StringValue: string } | { FieldKey: string; IntegerValue: number }> = [];
    for (const [nome, valor] of Object.entries(fields)) {
      const key = PLOOMES_CONTACT_FIELDS[nome as keyof typeof PLOOMES_CONTACT_FIELDS];
      if (key && valor) bbProps.push({ FieldKey: key, StringValue: valor });
    }
    // Score como NÚMERO (bb_lead_score, inteiro) — além do prefixo [SCORE: n] que segue no
    // texto da Descrição da Campanha. Só grava quando a LP calculou score (0 e negativo
    // são valores válidos; undefined é "não calculado" e deixa o campo vazio).
    if (typeof leadScore === 'number' && Number.isFinite(leadScore)) {
      bbProps.push({ FieldKey: PLOOMES_CONTACT_INT_FIELDS.bb_lead_score, IntegerValue: Math.trunc(leadScore) });
    }
    // Perguntas 7 e 6 do formulário v2: campos de OPÇÕES PRÉ-CADASTRADAS, que gravam o Id da
    // opção em `IntegerValue`. Resposta fora da tabela não é gravada como texto solto — fica
    // vazia, e o console registra, porque opção desconhecida aqui significa formulário e CRM
    // fora de sincronia, não um dado novo do lead.
    const idClube = data.clubStatus ? PLOOMES_OPCOES_CLUBE[data.clubStatus] : undefined;
    if (data.clubStatus && !idClube) {
      console.warn('[Ploomes] opção de clube sem Id na tabela do CRM:', data.clubStatus);
    }
    if (idClube) {
      bbProps.push({ FieldKey: PLOOMES_CONTACT_OPTION_FIELDS.bb_clube, IntegerValue: idClube });
    }
    const idSistema = data.currentSystem ? PLOOMES_OPCOES_SISTEMA[data.currentSystem] : undefined;
    if (data.currentSystem && !idSistema) {
      console.warn('[Ploomes] opção de sistema sem Id na tabela do CRM:', data.currentSystem);
    }
    if (idSistema) {
      bbProps.push({ FieldKey: PLOOMES_CONTACT_OPTION_FIELDS.bb_sistema, IntegerValue: idSistema });
    }
    // Formulário v3: "Quando quer começar?" (opção pré-cadastrada, mesmo padrão do clube e do sistema).
    const idQuando = data.startWhen ? PLOOMES_OPCOES_QUANDO[data.startWhen] : undefined;
    if (data.startWhen && !idQuando) {
      console.warn('[Ploomes] opção de "quando" sem Id na tabela do CRM:', data.startWhen);
    }
    if (idQuando) {
      bbProps.push({ FieldKey: PLOOMES_CONTACT_OPTION_FIELDS.bb_quando, IntegerValue: idQuando });
    }

    const ploomesData = {
      Name: data.barbershopName,
      // Campo nativo Email do Contact no Ploomes (mesmo nível de Name)
      ...(data.email ? { Email: data.email } : {}),
      OriginId: originId,
      Phones: [
        {
          PhoneNumber: data.whatsapp,
          TypeId: 2,
          CountryId: 0
        }
      ],
      OtherProperties: [
        {
          FieldKey: PLOOMES_LEGACY_FIELDS.ownerName,
          StringValue: data.ownerName || data.barbershopName
        },
        {
          FieldKey: PLOOMES_LEGACY_FIELDS.campaignDescStr,
          StringValue: originDesc || ''
        },
        // Campos LEGADOS de faturamento e colaboradores: recebem as STRINGS NOVAS
        // (as 5 faixas e as 4 de porte do formulário v2), não as antigas traduzidas.
        // O campo é o mesmo, o vocabulário é o novo — a data do deploy marca a virada.
        {
          FieldKey: PLOOMES_LEGACY_FIELDS.employeeCount,
          StringValue: data.employeeCount
        },
        ...(data.monthlyRevenue ? [{
          FieldKey: PLOOMES_LEGACY_FIELDS.monthlyRevenue,
          StringValue: data.monthlyRevenue
        }] : []),
        ...bbProps,
      ]
    };

    return ploomesData;
  }, [buildAttribution]);

  const createContact = useCallback(async (data: PloomesContactData): Promise<PloomesAPIResponse> => {
    const response = await fetch(PLOOMES_PROXY_URL, {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ action: 'createContact', payload: buildContactPayload(data) })
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Erro ao criar contato no Ploomes: ${response.status} - ${errorText}`);
    }

    return response.json();
  }, [buildContactPayload]);

  const createDeal = useCallback(async (
    contactId: number, 
    data: PloomesContactData
  ): Promise<{ Id: number; [key: string]: string | number | boolean | null | undefined }> => {
    const utmParams = getUtmParams();
    const utmMapping = getOriginMapping(utmParams);
    
    // Usa valor customizado se fornecido, senão usa o mapeamento de UTM
    const originId = customOriginId ?? utmMapping.originId;

    const dealData = {
      Title: data.barbershopName,
      PipelineId: 40043772,
      ContactId: contactId,
      OriginId: originId,
      OtherProperties: [
        ...(data.monthlyRevenue ? [{
          FieldKey: "deal_1AE384B9-A46A-4935-B751-67FEB42B0054",
          StringValue: data.monthlyRevenue
        }] : []),
        {
          FieldKey: "deal_A48BFA65-1923-469D-8B33-51C759A06F04",
          StringValue: data.employeeCount
        }
      ]
    };

    const response = await fetch(PLOOMES_PROXY_URL, {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ action: 'createDeal', payload: dealData })
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Erro ao criar deal no Ploomes: ${response.status} - ${errorText}`);
    }

    return response.json();
  }, [getUtmParams, getOriginMapping, customOriginId]);

  const checkPhoneExists = useCallback(async (phone: string): Promise<boolean> => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);

      // O predicado OData (match por chunks de dígitos) mora no route handler.
      const response = await fetch(PLOOMES_PROXY_URL, {
        method: 'POST',
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ action: 'checkPhone', phone }),
        signal: controller.signal,
      });

      clearTimeout(timeout);

      if (!response.ok) return false;
      const data = await response.json();
      return data.exists === true;
    } catch {
      return false;
    }
  }, []);

  /**
   * Cria o contato e devolve o id dele (`null` se a resposta vier sem). Antes devolvia `void`;
   * o id passou a sair para o curso de assinatura inscrever a pessoa com o contato certo
   * (contrato `02-contrato-tecnico.md` §2.2, no bestbarbers-ai). Ninguém lia o retorno antigo.
   */
  const submitLead = useCallback(async (data: PloomesContactData): Promise<{ contactId: number | null }> => {
    try {
      // Cria o contato no Ploomes
      const contactResponse = await createContact(data);
      
      // Nota: Conforme comentário no código original, a criação do deal
      // não está sendo executada pois foi ativada a automação no Ploomes
      // para criar sozinho. Mantendo a função disponível caso necessário.
      
      console.log('Contato criado com sucesso no Ploomes:', contactResponse);
      return { contactId: idDoContatoCriado(contactResponse) };
    } catch (error) {
      console.error('Erro ao enviar lead para Ploomes:', error);
      throw error;
    }
  }, [createContact]);

  /**
   * Anotação (registro) no contato e, quando já se sabe, no card. A consultoria grava o horário escolhido
   * (contrato 05-contrato-site-os.md §2). Devolve o id do registro; lança em erro HTTP para quem chama avisar.
   */
  const createInteractionRecord = useCallback(async (input: { contactId: number; dealId?: number | null; content: string }): Promise<number | null> => {
    // A rota monta o corpo do POST /InteractionRecords (TypeId 1) só com os 3 campos validados.
    const response = await fetch(PLOOMES_PROXY_URL, {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        action: 'createInteractionRecord',
        contactId: input.contactId,
        ...(input.dealId ? { dealId: input.dealId } : {}),
        content: input.content,
      }),
    });
    if (!response.ok) {
      throw new Error(`Erro ao criar registro no Ploomes: ${response.status} - ${await response.text()}`);
    }
    const data = await response.json();
    return idDoContatoCriado(data);
  }, []);

  return {
    createContact,
    createDeal,
    createInteractionRecord,
    checkPhoneExists,
    buildAttribution,
    buildContactPayload,
    submitLead
  };
};
