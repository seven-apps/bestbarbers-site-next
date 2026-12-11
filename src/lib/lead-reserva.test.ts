/**
 * O lado do navegador da reserva do lead: o corpo que sai do formulário e o POST que nunca lança.
 * Roda no `npm test` (node --test), sem rede: o fetch é falso.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LIMITES_RESERVA,
  MSG_RESERVA_FALHOU,
  ROTA_RESERVA,
  corpoDaReserva,
  reservarLead,
  type CorpoReserva,
} from "./lead-reserva.ts";

const FORM = {
  ownerName: "  Zé da Silva ",
  whatsapp: "(31) 97226-8877",
  barbershopName: "Barbearia do Zé",
  employeeCount: "2 profissionais",
  startWhen: "Este mês",
  email: " ZE@Barbearia.com ",
  clubStatus: "",
  currentSystem: "",
};

test("corpoDaReserva: leva o formulário, a página, as UTMs, o erro e o id do evento; campo vazio não vai", () => {
  const corpo = corpoDaReserva({
    formData: FORM,
    source: "clube",
    pagina: "/clube",
    utm: { utm_source: "facebook", utm_medium: null, utm_campaign: "CLUBE-DEZ", utm_content: "" },
    erro: new Error("Erro ao criar contato no Ploomes: 401 - x"),
    leadEventId: "1765480000000-zs",
  });
  assert.deepEqual(corpo, {
    ownerName: "Zé da Silva",
    whatsapp: "(31) 97226-8877",
    barbershopName: "Barbearia do Zé",
    employeeCount: "2 profissionais",
    startWhen: "Este mês",
    email: "ze@barbearia.com",
    source: "clube",
    pagina: "/clube",
    utm: { source: "facebook", campaign: "CLUBE-DEZ" },
    erro: "Erro ao criar contato no Ploomes: 401 - x",
    leadEventId: "1765480000000-zs",
  } satisfies CorpoReserva);
});

test("corpoDaReserva: o erro sai cortado em 300 e nada passa do teto", () => {
  const corpo = corpoDaReserva({
    formData: { ...FORM, ownerName: "N".repeat(500), clubStatus: "c".repeat(500) },
    erro: "e".repeat(5_000),
  });
  assert.equal(corpo.erro?.length, 300);
  assert.equal(corpo.ownerName.length, LIMITES_RESERVA.ownerName);
  assert.equal(corpo.clubStatus?.length, LIMITES_RESERVA.clubStatus);
  assert.equal(corpo.utm, undefined);
});

test("reservarLead: POST na rota com keepalive; 2xx = true", async () => {
  const chamadas: Array<{ url: string; init?: RequestInit }> = [];
  const ok = await reservarLead(corpoDaReserva({ formData: FORM }), {
    fetch: (async (url: string, init?: RequestInit) => {
      chamadas.push({ url, init });
      return new Response('{"ok":true}', { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(ok, true);
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].url, ROTA_RESERVA);
  assert.equal(chamadas[0].init?.method, "POST");
  assert.equal(chamadas[0].init?.keepalive, true);
  assert.equal(JSON.parse(String(chamadas[0].init?.body)).whatsapp, "(31) 97226-8877");
});

test("reservarLead: não-2xx, rede fora e timeout viram false (nunca lança)", async () => {
  for (const status of [400, 403, 429, 502, 503]) {
    const ok = await reservarLead(corpoDaReserva({ formData: FORM }), {
      fetch: (async () => new Response("{}", { status })) as unknown as typeof fetch,
    });
    assert.equal(ok, false, `HTTP ${status}`);
  }
  const rede = await reservarLead(corpoDaReserva({ formData: FORM }), {
    fetch: (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch,
  });
  assert.equal(rede, false);
  const lento = await reservarLead(corpoDaReserva({ formData: FORM }), {
    timeoutMs: 10,
    fetch: ((_url: string, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("abortado", "AbortError")));
      })) as unknown as typeof fetch,
  });
  assert.equal(lento, false);
});

test("a mensagem amigável não cita o Ploomes nem código HTTP", () => {
  assert.equal(MSG_RESERVA_FALHOU, "Não conseguimos registrar agora. Tente de novo em alguns minutos.");
  assert.doesNotMatch(MSG_RESERVA_FALHOU, /Ploomes|\d{3}/);
});
