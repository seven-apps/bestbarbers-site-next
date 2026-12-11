/**
 * Portão: a chave do Ploomes e a chamada direta à API dele só existem na rota de servidor.
 *
 * Por quê: até dez/2026 a chave ficava escrita no código do navegador (hook, v9, forms de Instagram e
 * 13 páginas da exportação do Webflow). Quem abria o DevTools tinha leitura e escrita no CRM, e em
 * 10/Dez/26 o Ploomes passou a recusar a chave (HTTP 401) e todo formulário parou de criar lead.
 * Em 31/Ago a troca pelo proxy já tinha sido revertida uma vez (commit 5983f85) — este teste falha
 * se alguém repetir o revert. O conserto para a rota respondendo 500 é setar PLOOMES_API_KEY na
 * Vercel, nunca devolver a chave ao client.
 *
 * Varre TODO src/ (incluindo src/bestbarbers.webflow/), menos a própria rota.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const RAIZ = resolve(import.meta.dirname, "../..");
const SRC = join(RAIZ, "src");
const ROTA = "src/app/api/ploomes/route.ts";

// Montado em partes para este arquivo não casar consigo mesmo num `git grep`.
const HOST_DA_API = ["api2", "ploomes", "com"].join(".");
/**
 * A chave do Ploomes é uma sequência hexadecimal de 128 caracteres. O piso de 100 deixa de fora o token
 * do ClickUp (64) que ainda mora em páginas da exportação do Webflow: é outro segredo, fora deste portão.
 */
const CARA_DE_CHAVE = /[0-9A-Fa-f]{100,}/;
/** Cabeçalho de autenticação do Ploomes. */
const CABECALHO_DA_CHAVE = /["']user-key["']\s*:/i;

function arquivos(dir: string, saida: string[] = []): string[] {
  for (const entrada of readdirSync(dir)) {
    if (entrada === "node_modules" || entrada === ".next") continue;
    const caminho = join(dir, entrada);
    if (statSync(caminho).isDirectory()) arquivos(caminho, saida);
    else if (/\.(ts|tsx|js|jsx|mjs|html)$/.test(entrada)) saida.push(caminho);
  }
  return saida;
}

const fora = arquivos(SRC)
  .map((caminho) => ({ caminho, rel: relative(RAIZ, caminho).split("\\").join("/") }))
  .filter(({ rel }) => rel !== ROTA);

test("nenhum arquivo de src/ fora da rota chama a API do Ploomes direto", () => {
  const achados = fora.filter(({ caminho }) => readFileSync(caminho, "utf8").includes(HOST_DA_API)).map(({ rel }) => rel);
  assert.deepEqual(achados, [], `chamam ${HOST_DA_API} direto (use /api/ploomes): ${achados.join(", ")}`);
});

test("nenhum arquivo de src/ fora da rota manda o cabeçalho user-key nem carrega cara de chave", () => {
  const achados = fora
    .filter(({ caminho }) => {
      const texto = readFileSync(caminho, "utf8");
      return CABECALHO_DA_CHAVE.test(texto) || CARA_DE_CHAVE.test(texto);
    })
    .map(({ rel }) => rel);
  // Só o nome do arquivo na mensagem: o valor nunca vai para log.
  assert.deepEqual(achados, [], `arquivos com user-key ou sequência hex longa: ${achados.join(", ")}`);
});

test("a rota lê a chave só da env do servidor, sem prefixo NEXT_PUBLIC e sem valor escrito", () => {
  const rota = readFileSync(join(RAIZ, ROTA), "utf8");
  assert.match(rota, /process\.env\.PLOOMES_API_KEY/);
  assert.doesNotMatch(rota, /NEXT_PUBLIC_PLOOMES/);
  assert.doesNotMatch(rota, CARA_DE_CHAVE);
});
