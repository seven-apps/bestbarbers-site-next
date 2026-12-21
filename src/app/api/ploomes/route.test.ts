/**
 * O proxy /api/ploomes: a chave sai do servidor (env), o corpo do Ploomes volta igual para o client,
 * e a ação nova `createInteractionRecord` só repassa os 3 campos validados.
 * Roda no `npm test` (node --test), sem rede: o fetch é falso e a chave é de mentira.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import type { NextRequest } from "next/server";

// O pacote `next` não tem mapa de "exports": o ESM do Node não resolve `next/server` sem a extensão,
// que é como a rota importa (o bundler do Next resolve). Só neste teste, `next/server` vira `next/server.js`.
type Resolver = (spec: string, ctx: unknown) => unknown;
(nodeModule as unknown as {
  registerHooks: (h: { resolve: (spec: string, ctx: unknown, next: Resolver) => unknown }) => void;
}).registerHooks({
  resolve: (spec, ctx, next) => next(spec === "next/server" ? "next/server.js" : spec, ctx),
});

const CHAVE_DE_TESTE = "chave-de-teste-nao-e-a-real";

type Chamada = { url: string; init?: RequestInit };
let chamadas: Chamada[] = [];
let respostaFalsa: () => Response = () => new Response("{}", { status: 200 });
const fetchOriginal = globalThis.fetch;
const envOriginal = process.env.PLOOMES_API_KEY;

let POST: (req: NextRequest) => Promise<Response>;

before(async () => {
  ({ POST } = await import("./route.ts"));
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    chamadas.push({ url: String(url), init });
    return respostaFalsa();
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = fetchOriginal;
  if (envOriginal === undefined) delete process.env.PLOOMES_API_KEY;
  else process.env.PLOOMES_API_KEY = envOriginal;
});

beforeEach(() => {
  chamadas = [];
  process.env.PLOOMES_API_KEY = CHAVE_DE_TESTE;
  respostaFalsa = () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
});

// Cada pedido sai de um IP novo, para o limite por IP só aparecer no teste dele.
let ipSeq = 0;
const ipNovo = () => `10.1.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`;

function pedido(corpo: unknown, opcoes: { origin?: string | null; ip?: string } = {}): NextRequest {
  const headers: Record<string, string> = { "Content-Type": "application/json", "x-forwarded-for": opcoes.ip ?? ipNovo() };
  const origin = opcoes.origin === undefined ? "https://www.bestbarbers.app" : opcoes.origin;
  if (origin) headers.origin = origin;
  return new Request("http://localhost/api/ploomes", {
    method: "POST",
    headers,
    body: JSON.stringify(corpo),
  }) as unknown as NextRequest;
}

function cabecalho(c: Chamada, nome: string): string | undefined {
  return (c.init?.headers as Record<string, string> | undefined)?.[nome];
}

test("sem PLOOMES_API_KEY no servidor a rota responde 500 e não chama o Ploomes (o apagão de 28/Ago)", async () => {
  delete process.env.PLOOMES_API_KEY;
  const res = await POST(pedido({ action: "checkPhone", phone: "(31) 97226-8877" }));
  assert.equal(res.status, 500);
  assert.equal(chamadas.length, 0);
});

test("createContact: forward transparente — o client segue lendo value[0].Id e o status do Ploomes", async () => {
  respostaFalsa = () =>
    new Response(JSON.stringify({ value: [{ Id: 4242 }] }), { status: 200, headers: { "content-type": "application/json" } });
  const payload = { Name: "Barbearia do Zé", OriginId: 40210374, Phones: [{ PhoneNumber: "(31) 97226-8877", TypeId: 2, CountryId: 0 }] };
  const res = await POST(pedido({ action: "createContact", payload }));
  assert.equal(res.status, 200);
  assert.equal(((await res.json()) as { value: Array<{ Id: number }> }).value[0].Id, 4242);
  assert.equal(chamadas.length, 1);
  assert.match(chamadas[0].url, /\/Contacts$/);
  assert.equal(chamadas[0].init?.method, "POST");
  assert.equal(cabecalho(chamadas[0], "user-key"), CHAVE_DE_TESTE);
  assert.deepEqual(JSON.parse(String(chamadas[0].init?.body)), payload);
});

test("createContact: erro do Ploomes volta com o mesmo status e corpo (o form mostra a mensagem)", async () => {
  respostaFalsa = () => new Response('{"error":"Unauthorized"}', { status: 401, headers: { "content-type": "application/json" } });
  const res = await POST(pedido({ action: "createContact", payload: { Name: "X", Phones: [{ PhoneNumber: "1" }] } }));
  assert.equal(res.status, 401);
  assert.equal(await res.text(), '{"error":"Unauthorized"}');
});

test("checkPhone: responde { exists } a partir do GET filtrado por telefone", async () => {
  respostaFalsa = () => new Response(JSON.stringify({ value: [{ Id: 1, Name: "A" }] }), { status: 200 });
  const res = await POST(pedido({ action: "checkPhone", phone: "(31) 97226-8877" }));
  assert.deepEqual(await res.json(), { exists: true });
  assert.equal(chamadas.length, 1);
  const url = decodeURIComponent(chamadas[0].url);
  assert.match(url, /\/Contacts\?\$filter=Phones\/any\(p: contains\(p\/PhoneNumber, '8877'\) and contains\(p\/PhoneNumber, '97226'\)\)/);
  assert.equal(cabecalho(chamadas[0], "user-key"), CHAVE_DE_TESTE);
});

test("checkPhone: Ploomes fora responde exists:false (o dedup nunca trava um lead)", async () => {
  respostaFalsa = () => new Response("boom", { status: 503 });
  const res = await POST(pedido({ action: "checkPhone", phone: "31972268877" }));
  assert.deepEqual(await res.json(), { exists: false });
});

test("createInteractionRecord: a rota monta o corpo só com contato, card, TypeId 1 e texto", async () => {
  respostaFalsa = () => new Response(JSON.stringify({ value: [{ Id: 77 }] }), { status: 200, headers: { "content-type": "application/json" } });
  const res = await POST(
    pedido({ action: "createInteractionRecord", contactId: 10, dealId: 20, content: "Horário escolhido: amanhã 10h", payload: { OwnerId: 1 }, TypeId: 9 }),
  );
  assert.equal(res.status, 200);
  assert.equal(((await res.json()) as { value: Array<{ Id: number }> }).value[0].Id, 77);
  assert.equal(chamadas.length, 1);
  assert.match(chamadas[0].url, /\/InteractionRecords$/);
  assert.equal(chamadas[0].init?.method, "POST");
  assert.equal(cabecalho(chamadas[0], "user-key"), CHAVE_DE_TESTE);
  assert.deepEqual(JSON.parse(String(chamadas[0].init?.body)), { ContactId: 10, DealId: 20, TypeId: 1, Content: "Horário escolhido: amanhã 10h" });
});

test("createInteractionRecord: sem card (dealId nulo) não manda DealId", async () => {
  await POST(pedido({ action: "createInteractionRecord", contactId: 10, dealId: null, content: "ficha" }));
  assert.deepEqual(JSON.parse(String(chamadas[0].init?.body)), { ContactId: 10, TypeId: 1, Content: "ficha" });
});

test("createInteractionRecord: entrada inválida responde 400 e não chama o Ploomes", async () => {
  const invalidos = [
    { contactId: "10", content: "x" },
    { contactId: 0, content: "x" },
    { contactId: 10, dealId: "20", content: "x" },
    { contactId: 10, content: "   " },
    { contactId: 10, content: "x".repeat(20_001) },
  ];
  for (const corpo of invalidos) {
    const res = await POST(pedido({ action: "createInteractionRecord", ...corpo }));
    assert.equal(res.status, 400, JSON.stringify(corpo).slice(0, 80));
  }
  assert.equal(chamadas.length, 0);
});

test("ação desconhecida responde 400 (a rota não é passthrough genérico)", async () => {
  const res = await POST(pedido({ action: "get", path: "/Users" }));
  assert.equal(res.status, 400);
  assert.equal(chamadas.length, 0);
});

// ─── Filtro de 21/Dez/26: origem, limite por IP e o robô do formulário do curso ───────────────

const CONTATO = { Name: "Barbearia do Zé", OriginId: 40210374, Phones: [{ PhoneNumber: "(31) 97226-8877", TypeId: 2, CountryId: 0 }] };

test("403: pedido de outra origem (ou sem origem) não chega ao Ploomes", async () => {
  for (const origin of ["https://exemplo.invalid", "https://bestbarbers.app.exemplo.invalid", null]) {
    const res = await POST(pedido({ action: "createContact", payload: CONTATO }, { origin }));
    assert.equal(res.status, 403, String(origin));
  }
  assert.equal(chamadas.length, 0);
});

test("aceita o site, a prévia da Vercel deste projeto e o localhost", async () => {
  for (const origin of ["https://bestbarbers.app", "https://bestbarbers-site-next-git-x-bestbarbers.vercel.app", "http://localhost:3000"]) {
    const res = await POST(pedido({ action: "createContact", payload: CONTATO }, { origin }));
    assert.equal(res.status, 200, origin);
  }
  assert.equal(chamadas.length, 3);
});

test("400: createContact com dono e barbearia de letras aleatórias (o robô de dez/26) não chega ao Ploomes", async () => {
  const payload = {
    ...CONTATO,
    Name: "YHXDzXrahfjWRpemoe",
    OtherProperties: [{ FieldKey: "contact_DA6F2406-FE50-4EFC-BBB5-A3463435B427", StringValue: "VDuVRfopdKGIcAjnE" }],
  };
  const res = await POST(pedido({ action: "createContact", payload }));
  assert.equal(res.status, 400);
  assert.equal(chamadas.length, 0);
});

test("barbearia em CamelCase com dono de gente passa", async () => {
  const payload = {
    ...CONTATO,
    Name: "BarberShopPremium",
    OtherProperties: [{ FieldKey: "contact_DA6F2406-FE50-4EFC-BBB5-A3463435B427", StringValue: "Zé da Silva" }],
  };
  const res = await POST(pedido({ action: "createContact", payload }));
  assert.equal(res.status, 200);
  assert.equal(chamadas.length, 1);
});

test("429: o 11º contato do mesmo IP em 10 minutos é barrado, e o 61º pedido de qualquer tipo também", async () => {
  const ip = "10.9.9.9";
  for (let i = 0; i < 10; i++) {
    assert.equal((await POST(pedido({ action: "createContact", payload: CONTATO }, { ip }))).status, 200);
  }
  assert.equal((await POST(pedido({ action: "createContact", payload: CONTATO }, { ip }))).status, 429);
  assert.equal(chamadas.length, 10);

  const outroIp = "10.9.9.10";
  for (let i = 0; i < 60; i++) {
    await POST(pedido({ action: "checkPhone", phone: "(31) 97226-8877" }, { ip: outroIp }));
  }
  assert.equal((await POST(pedido({ action: "checkPhone", phone: "(31) 97226-8877" }, { ip: outroIp }))).status, 429);
});
