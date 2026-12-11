/**
 * RESERVA DO LEAD no useLeadForm (dez/2026): o Ploomes recusa → o lead vai para /api/lead-reserva → a
 * pessoa vê o sucesso de sempre; a reserva também falha → mensagem amigável, nunca o erro cru.
 *
 * Duas camadas, como em `useLeadForm.eventos.test.ts` e `lead-nutricao.test.ts` (o repositório não tem
 * harness de hook: sem jsdom, sem testing-library, e os aliases `@/` não resolvem fora do build):
 *   1. EXECUÇÃO: o caminho do envio com as funções reais (`cadastrarContatoNovo` + `desfechoDaFalha` +
 *      `reservarLead`) e fetch falso — o Ploomes lança, a reserva é chamada, o desfecho é o certo;
 *   2. CONTRATO NO CÓDIGO-FONTE: o hook liga as peças do jeito certo (a reserva só antes do CRM, sem
 *      pixel nem CAPI no sucesso da reserva, validação e "Já estamos em contato" intactos).
 *
 * Runner: `node --test`. Rodar: `npm test`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { cadastrarContatoNovo } from "../lib/lead-nutricao.ts";
import {
  MSG_RESERVA_FALHOU,
  ROTA_RESERVA,
  corpoDaReserva,
  desfechoDaFalha,
  reservarLead,
  type CorpoReserva,
  type DesfechoDaFalha,
} from "../lib/lead-reserva.ts";
import { errosDeQualificacao } from "../lib/qualificacao.ts";

const ERRO_401 = 'Erro ao criar contato no Ploomes: 401 - {"error":"Unauthorized"}';

const FORM = {
  ownerName: "Zé da Silva",
  whatsapp: "(31) 97226-8877",
  barbershopName: "Barbearia do Zé",
  employeeCount: "2 profissionais",
  startWhen: "Este mês",
  email: "",
  clubStatus: "",
  currentSystem: "",
};

/**
 * O miolo do `handleSubmit` reduzido ao que importa aqui: o cadastro do contato novo (o `submitLead`
 * real lança com o status do Ploomes) e o `catch` decidindo pela reserva.
 */
async function enviar(respostaDaReserva: () => Promise<Response>): Promise<{
  desfecho: DesfechoDaFalha;
  reservas: CorpoReserva[];
}> {
  const reservas: CorpoReserva[] = [];
  const fetchFalso = (async (url: string, init?: RequestInit) => {
    assert.equal(url, ROTA_RESERVA);
    reservas.push(JSON.parse(String(init?.body)));
    return respostaDaReserva();
  }) as unknown as typeof fetch;

  let cadastroNoCrm = false;
  try {
    await cadastrarContatoNovo(
      "sdr",
      async () => ({ ok: false, motivo: "nao_usado" }),
      async () => {
        throw new Error(ERRO_401);
      },
    );
    cadastroNoCrm = true;
    throw new Error("não deveria chegar aqui");
  } catch (error) {
    const desfecho = await desfechoDaFalha({
      cadastroNoCrm,
      erro: error,
      corpo: () => corpoDaReserva({ formData: FORM, source: "clube", pagina: "/clube", erro: error, leadEventId: "1-zs" }),
      reservar: (corpo) => reservarLead(corpo, { fetch: fetchFalso }),
    });
    return { desfecho, reservas };
  }
}

test("Ploomes recusa → a reserva é chamada com o lead e o erro → sucesso, sem mensagem de erro", async () => {
  const { desfecho, reservas } = await enviar(async () => new Response('{"ok":true}', { status: 200 }));
  assert.deepEqual(desfecho, { desfecho: "reservado" });
  assert.equal(reservas.length, 1);
  assert.equal(reservas[0].ownerName, "Zé da Silva");
  assert.equal(reservas[0].whatsapp, "(31) 97226-8877");
  assert.equal(reservas[0].barbershopName, "Barbearia do Zé");
  assert.equal(reservas[0].erro, ERRO_401);
  assert.equal(reservas[0].leadEventId, "1-zs");
});

test("Ploomes recusa e a reserva também falha → a mensagem amigável, nunca o erro cru", async () => {
  for (const resposta of [
    async () => new Response("{}", { status: 502 }),
    async () => new Response("{}", { status: 503 }),
    async () => {
      throw new TypeError("Failed to fetch");
    },
  ]) {
    const { desfecho, reservas } = await enviar(resposta);
    assert.deepEqual(desfecho, { desfecho: "falhou", mensagem: MSG_RESERVA_FALHOU });
    assert.equal(reservas.length, 1);
  }
  // O LeadFormModal (e os outros formulários) pintam campo de vermelho pelo submitError: a mensagem
  // da reserva não marca pergunta nenhuma.
  assert.deepEqual(errosDeQualificacao(MSG_RESERVA_FALHOU), { employeeCount: false, startWhen: false });
});

test("montar o corpo lançou → conta como reserva que falhou (o catch nunca lança)", async () => {
  const desfecho = await desfechoDaFalha({
    cadastroNoCrm: false,
    erro: new Error(ERRO_401),
    corpo: () => {
      throw new Error("window sumiu");
    },
    reservar: async () => true,
  });
  assert.deepEqual(desfecho, { desfecho: "falhou", mensagem: MSG_RESERVA_FALHOU });
});

test("exceção DEPOIS do CRM não chama a reserva (avisaria 'sem card' de um lead com card)", async () => {
  let chamou = false;
  const desfecho = await desfechoDaFalha({
    cadastroNoCrm: true,
    erro: new Error("a página quebrou no onSuccess"),
    corpo: () => corpoDaReserva({ formData: FORM }),
    reservar: async () => {
      chamou = true;
      return true;
    },
  });
  assert.equal(chamou, false);
  assert.deepEqual(desfecho, { desfecho: "erro-depois-do-crm", mensagem: "a página quebrou no onSuccess" });
});

// ── Contrato no código-fonte do hook ──────────────────────────────────────────────────────────

const fonte = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "useLeadForm.ts"), "utf8");

/** Do `catch (error)` do handleSubmit até o `finally`. */
const blocoCatch = (() => {
  const i = fonte.indexOf("} catch (error) {");
  const f = fonte.indexOf("} finally {", i);
  assert.ok(i > 0 && f > i, "catch do handleSubmit não encontrado — o teste precisa ser reancorado");
  return fonte.slice(i, f);
})();

/** O ramo do sucesso pela reserva: do `if (falha.desfecho === 'reservado')` até o `return;` dele. */
const ramoReservado = (() => {
  const i = blocoCatch.indexOf("if (falha.desfecho === 'reservado')");
  const f = blocoCatch.indexOf("return;", i);
  assert.ok(i > 0 && f > i, "ramo 'reservado' não encontrado");
  return blocoCatch.slice(i, f);
})();

test("o catch decide pela reserva e passa se o lead já está no CRM", () => {
  assert.match(blocoCatch, /await desfechoDaFalha\(\{\s*cadastroNoCrm,/);
  assert.match(blocoCatch, /corpoDaReserva\(\{/);
  // Nenhum caminho do catch põe o erro cru na tela: só a mensagem que o desfecho escolheu.
  assert.match(blocoCatch, /setSubmitError\(falha\.mensagem\)/);
  assert.doesNotMatch(blocoCatch, /setSubmitError\((error|errorMessage)/);
});

test("`cadastroNoCrm` vira true logo depois do cadastro, antes de pixel e CAPI", () => {
  const marca = fonte.indexOf("cadastroNoCrm = true;");
  assert.ok(marca > fonte.indexOf("await cadastrarContatoNovo("), "a marca vem depois do contato novo");
  assert.ok(marca > fonte.indexOf("dealIdLucas = dealIdDoLucasNoRecadastro(recadastro);"), "e depois do recadastro");
  assert.ok(marca < fonte.indexOf("const pixelPromises"), "e antes do disparo do pixel");
  assert.equal([...fonte.matchAll(/cadastroNoCrm = true;/g)].length, 1);
});

test("sucesso pela reserva: mesmo estado de enviado e onSuccess, sem pixel, sem CAPI, sem Lucas", () => {
  assert.match(ramoReservado, /setSubmitted\(true\)/);
  assert.match(ramoReservado, /onSuccess\?\.\(/);
  assert.match(ramoReservado, /caminho: 'sdr'/);
  assert.match(ramoReservado, /dealId: null/);
  assert.match(ramoReservado, /contactId: null/);
  const codigo = ramoReservado.replace(/^\s*\/\/.*$/gm, "");
  for (const proibido of ["trackLead", "trackQualifiedLead", "trackNonCatalogEvent", "sendCapiEvent", "abrirConversaComLucas", "dealIdLucas", "setSubmitError"]) {
    assert.doesNotMatch(codigo, new RegExp(proibido), `o ramo da reserva cita ${proibido}`);
  }
});

test("validação e 'Já estamos em contato' continuam iguais (saem antes da reserva, sem exceção)", () => {
  assert.match(
    fonte,
    /const validationError = validateForm\(\);\s*if \(validationError\) \{\s*setSubmitError\(validationError\);\s*return;\s*\}/,
  );
  assert.match(
    fonte,
    /if \(!recadastro\.ok\) \{[\s\S]*?setSubmitError\('Já estamos em contato com este WhatsApp! Em breve um especialista te chama\.'\);\s*setIsSubmitting\(false\);\s*return;\s*\}/,
  );
  // A validação roda antes do `try`: erro de formulário nunca chega à reserva.
  assert.ok(fonte.indexOf("const validationError = validateForm();") < fonte.indexOf("let cadastroNoCrm = false;"));
});
