/**
 * A rota /api/lead-reserva: o lead que o Ploomes recusou vira uma mensagem no Discord, com o filtro
 * leve (origem + limite por IP), a validação e a mensagem neutralizada (sem markdown, crase nem @).
 * Roda no `npm test` (node --test), sem rede: o fetch é falso e o webhook é de mentira.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import type { NextRequest } from "next/server";

// Mesmo desvio do teste do /api/ploomes: `next/server` vira `next/server.js` só aqui (o ESM do Node
// não resolve o pacote sem extensão; o bundler do Next resolve).
type Resolver = (spec: string, ctx: unknown) => unknown;
(nodeModule as unknown as {
  registerHooks: (h: { resolve: (spec: string, ctx: unknown, next: Resolver) => unknown }) => void;
}).registerHooks({
  resolve: (spec, ctx, next) => next(spec === "next/server" ? "next/server.js" : spec, ctx),
});

const WEBHOOK_DE_TESTE = "https://discord.invalid/api/webhooks/teste/nao-e-o-real";
const ORIGEM = "https://www.bestbarbers.app";

type Chamada = { url: string; init?: RequestInit };
let chamadas: Chamada[] = [];
let respostaFalsa: () => Response | Promise<Response> = () => new Response(null, { status: 204 });
const fetchOriginal = globalThis.fetch;
const envOriginal = process.env.DISCORD_WEBHOOK_RESERVA_LEAD;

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
  if (envOriginal === undefined) delete process.env.DISCORD_WEBHOOK_RESERVA_LEAD;
  else process.env.DISCORD_WEBHOOK_RESERVA_LEAD = envOriginal;
});

beforeEach(() => {
  chamadas = [];
  process.env.DISCORD_WEBHOOK_RESERVA_LEAD = WEBHOOK_DE_TESTE;
  respostaFalsa = () => new Response(null, { status: 204 });
});

// Cada pedido sai de um IP novo, para o limite por IP só aparecer no teste dele.
let ipSeq = 0;
const ipNovo = () => `10.0.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`;

const LEAD = {
  ownerName: "Zé da Silva",
  whatsapp: "(31) 97226-8877",
  barbershopName: "Barbearia do Zé",
  employeeCount: "2 profissionais",
  startWhen: "Este mês",
  email: "ze@barbearia.com.br",
  source: "clube",
  pagina: "/clube",
  utm: { source: "facebook", medium: "cpc", campaign: "CLUBE-DEZ", content: "p2-video-ze" },
  erro: "Erro ao criar contato no Ploomes: 401 - {\"error\":\"Unauthorized\"}",
  leadEventId: "1765480000000-zs",
};

function pedido(
  corpo: unknown,
  opcoes: { origin?: string | null; referer?: string; ip?: string; cru?: string } = {},
): NextRequest {
  const headers: Record<string, string> = { "Content-Type": "application/json", "x-forwarded-for": opcoes.ip ?? ipNovo() };
  const origin = opcoes.origin === undefined ? ORIGEM : opcoes.origin;
  if (origin) headers.origin = origin;
  if (opcoes.referer) headers.referer = opcoes.referer;
  return new Request("http://localhost/api/lead-reserva", {
    method: "POST",
    headers,
    body: opcoes.cru ?? JSON.stringify(corpo),
  }) as unknown as NextRequest;
}

function corpoEnviado(c: Chamada): { content: string; allowed_mentions: { parse: unknown[] } } {
  return JSON.parse(String(c.init?.body));
}

/** Captura console.log/warn/error durante `fn` — para provar que nenhum dado do lead vai ao log. */
async function comConsoleCapturado(fn: () => Promise<void>): Promise<string> {
  const linhas: string[] = [];
  const originais = { log: console.log, warn: console.warn, error: console.error };
  const guardar = (...a: unknown[]) => void linhas.push(a.map(String).join(" "));
  console.log = guardar;
  console.warn = guardar;
  console.error = guardar;
  try {
    await fn();
  } finally {
    Object.assign(console, originais);
  }
  return linhas.join("\n");
}

test("200: posta no webhook com allowed_mentions vazio e a mensagem completa em pt-BR", async () => {
  const res = await POST(pedido(LEAD));
  assert.equal(res.status, 200);
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].url, WEBHOOK_DE_TESTE);
  assert.equal(chamadas[0].init?.method, "POST");
  assert.ok(chamadas[0].init?.signal, "sem timeout o pedido ficaria preso no Discord");

  const { content, allowed_mentions } = corpoEnviado(chamadas[0]);
  assert.deepEqual(allowed_mentions, { parse: [] });
  assert.ok(content.length < 2000, `mensagem com ${content.length} caracteres`);
  assert.match(content.split("\n")[0], /Lead do site sem card: o Ploomes recusou\. Criar o card à mão e chamar\./);
  assert.match(content, /Nome: Zé da Silva/);
  assert.match(content, /https:\/\/wa\.me\/5531972268877/);
  assert.match(content, /Barbearia: Barbearia do Zé/);
  assert.match(content, /Equipe: 2 profissionais/);
  assert.match(content, /Quando quer começar: Este mês/);
  // E-mail válido entre crases nossas, sem o espaço invisível: o SDR copia o endereço certo.
  assert.match(content, /E-mail: `ze@barbearia\.com\.br`/);
  assert.match(content, /Página: \/clube · clube/);
  assert.match(content, /UTMs: source=facebook · medium=cpc · campaign=CLUBE\\-DEZ · content=p2\\-video\\-ze/);
  assert.match(content, /Erro: Erro ao criar contato no Ploomes: 401/);
  assert.match(content, /Hora: \d{2}\/\d{2}\/\d{4},? \d{2}:\d{2} \(BRT\)/);
});

test("200: @everyone, crase e markdown do usuário chegam neutralizados", async () => {
  const res = await POST(
    pedido({
      ...LEAD,
      ownerName: "@everyone **grátis** `x`",
      barbershopName: "@here <@123> # Título",
      email: "a@everyone.com",
      erro: "linha 1\n# linha 2 @everyone",
    }),
  );
  assert.equal(res.status, 200);
  const { content, allowed_mentions } = corpoEnviado(chamadas[0]);
  assert.deepEqual(allowed_mentions, { parse: [] });
  assert.doesNotMatch(content, /@everyone/);
  assert.doesNotMatch(content, /@here/);
  assert.doesNotMatch(content, /<@123>/);
  assert.doesNotMatch(content, /\*\*grátis\*\*/);
  assert.doesNotMatch(content, /`x`/);
  // A quebra de linha do usuário não abre título no Discord: o erro fica numa linha só.
  assert.match(content, /Erro: linha 1 \\# linha 2/);
  assert.equal(content.split("\n").filter((l) => l.startsWith("#")).length, 0);
});

test("200: campos enormes são cortados e a mensagem fica abaixo de 2000 caracteres", async () => {
  // "-" e "*" dobram de tamanho no escape do markdown: é o pior caso da mensagem. 600 por campo
  // mantém o corpo abaixo do teto de 10 mil caracteres (acima dele a rota já responde 400).
  const longo = "-".repeat(600);
  const res = await POST(
    pedido({
      ...LEAD,
      ownerName: "N".repeat(120),
      barbershopName: "B".repeat(120),
      employeeCount: longo,
      startWhen: longo,
      email: longo,
      clubStatus: longo,
      currentSystem: longo,
      source: longo,
      pagina: longo,
      utm: { source: "-".repeat(500), medium: "-".repeat(500), campaign: "-".repeat(500), content: "-".repeat(500) },
      erro: "*".repeat(600),
      leadEventId: longo,
    }),
  );
  assert.equal(res.status, 200);
  assert.ok(corpoEnviado(chamadas[0]).content.length < 2000);
});

test("200: número com DDI não ganha 55 em dobro no link", async () => {
  await POST(pedido({ ...LEAD, whatsapp: "+55 31 97226-8877" }));
  assert.match(corpoEnviado(chamadas[0]).content, /https:\/\/wa\.me\/5531972268877(?!\d)/);
});

test("200: aceita a prévia da Vercel deste projeto, o localhost e o Referer quando falta o Origin", async () => {
  for (const origin of [
    "https://bestbarbers-site-next-puraz4a9l-bestbarbers.vercel.app",
    "https://bestbarbers-site-next-git-feat-reserva-lead-dez26-bestbarbers.vercel.app",
    "http://localhost:3000",
    "https://bestbarbers.app",
  ]) {
    const res = await POST(pedido(LEAD, { origin }));
    assert.equal(res.status, 200, origin);
  }
  const res = await POST(pedido(LEAD, { origin: null, referer: "https://www.bestbarbers.app/clube?utm_source=x" }));
  assert.equal(res.status, 200);
});

test("403: origem fora da lista (ou ausente) não chega ao Discord", async () => {
  for (const origin of [
    "https://evil.example",
    "https://bestbarbers.app.evil.example",
    "https://outro-projeto.vercel.app",
    "https://bestbarbers-site-next-x-outro-time.vercel.app",
    null,
  ]) {
    const res = await POST(pedido(LEAD, { origin }));
    assert.equal(res.status, 403, String(origin));
  }
  assert.equal(chamadas.length, 0);
});

test("429: o sexto envio do mesmo IP em 10 minutos é barrado", async () => {
  const ip = "203.0.113.7";
  for (let i = 0; i < 5; i++) {
    assert.equal((await POST(pedido(LEAD, { ip }))).status, 200, `envio ${i + 1}`);
  }
  const res = await POST(pedido(LEAD, { ip }));
  assert.equal(res.status, 429);
  assert.equal(chamadas.length, 5);
  // Outro IP segue passando.
  assert.equal((await POST(pedido(LEAD))).status, 200);
});

test("400: dados inválidos não chegam ao Discord", async () => {
  const invalidos: unknown[] = [
    { ...LEAD, whatsapp: "319722688" }, // 9 dígitos
    { ...LEAD, whatsapp: "55319722688770" }, // 14 dígitos
    { ...LEAD, whatsapp: undefined },
    { ...LEAD, ownerName: "   " },
    { ...LEAD, ownerName: "N".repeat(121) },
    { ...LEAD, barbershopName: "" },
    { ...LEAD, barbershopName: "B".repeat(121) },
    { ...LEAD, ownerName: 42 },
    [LEAD],
    null,
  ];
  for (const corpo of invalidos) {
    const res = await POST(pedido(corpo));
    assert.equal(res.status, 400, JSON.stringify(corpo)?.slice(0, 80));
  }
  assert.equal((await POST(pedido(null, { cru: "não é json" }))).status, 400);
  assert.equal((await POST(pedido(null, { cru: JSON.stringify({ ...LEAD, erro: "x".repeat(20_000) }) }))).status, 400);
  assert.equal(chamadas.length, 0);
});

test("200 sem postar: dono e barbearia de letras aleatórias (o robô de dez/26) não chegam ao canal", async () => {
  const res = await POST(pedido({ ...LEAD, ownerName: "VDuVRfopdKGIcAjnE", barbershopName: "YHXDzXrahfjWRpemoe" }));
  assert.equal(res.status, 200);
  assert.equal(chamadas.length, 0);
});

test("200: barrado pelo campo-isca ou pela pressa chega ao canal com título próprio; motivo desconhecido é ignorado", async () => {
  await POST(pedido({ ...LEAD, barrado: "campo-isca" }));
  await POST(pedido({ ...LEAD, barrado: "rapido-demais" }));
  await POST(pedido({ ...LEAD, barrado: "qualquer-coisa" }));
  assert.equal(chamadas.length, 3);
  assert.match(corpoEnviado(chamadas[0]).content, /^\*\*Envio barrado como robô: preencheu o campo escondido\./);
  assert.match(corpoEnviado(chamadas[1]).content, /^\*\*Envio barrado como robô: enviado em menos de 2 segundos\./);
  assert.match(corpoEnviado(chamadas[2]).content, /^\*\*Lead do site sem card: o Ploomes recusou\./);
});

test("503: sem DISCORD_WEBHOOK_RESERVA_LEAD a rota avisa e não chama nada", async () => {
  delete process.env.DISCORD_WEBHOOK_RESERVA_LEAD;
  const res = await POST(pedido(LEAD));
  assert.equal(res.status, 503);
  assert.equal(chamadas.length, 0);
});

test("502: Discord não-2xx ou sem resposta em 5 s", async () => {
  respostaFalsa = () => new Response("rate limited", { status: 429 });
  assert.equal((await POST(pedido(LEAD))).status, 502);

  respostaFalsa = () => new Response("boom", { status: 500 });
  assert.equal((await POST(pedido(LEAD))).status, 502);

  respostaFalsa = () => Promise.reject(new DOMException("The operation was aborted due to timeout", "TimeoutError"));
  assert.equal((await POST(pedido(LEAD))).status, 502);
});

test("o console só leva o status: nenhum dado do lead vai para o log", async () => {
  const log = await comConsoleCapturado(async () => {
    await POST(pedido(LEAD));
    respostaFalsa = () => new Response("boom", { status: 500 });
    await POST(pedido(LEAD));
    respostaFalsa = () => Promise.reject(new Error("rede"));
    await POST(pedido(LEAD));
    delete process.env.DISCORD_WEBHOOK_RESERVA_LEAD;
    await POST(pedido(LEAD));
  });
  assert.ok(log.length > 0, "a rota deveria registrar o status");
  for (const dado of ["Zé", "97226", "8877", "Barbearia do Zé", "ze@barbearia", "Unauthorized", "CLUBE-DEZ"]) {
    assert.ok(!log.includes(dado), `o log vazou "${dado}"`);
  }
});
