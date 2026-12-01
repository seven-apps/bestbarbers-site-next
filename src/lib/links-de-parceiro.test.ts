/**
 * Links curtos de parceiro (01/Dez/26): bestbarbers.app/<parceiro> e /<parceiro>/<página>.
 * Trava os quatro pontos que quebrariam o link em silêncio:
 *   1. a página da lista existe no site;
 *   2. o curto não colide com uma rota de primeiro nível nem com outro redirecionamento;
 *   3. o destino, com o `fbclid` que o Instagram cola, credita a origem do parceiro e o nome dele;
 *   4. o /welker e o /caravelli, que já circulam, seguem com o destino de antes.
 *
 * Runner: `node --test` (Node ≥ 22.6 lê `.ts` sem build). Rodar: `npm test`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import * as moduloLinks from "./links-de-parceiro.ts";
import * as moduloUtm from "../hooks/useUtmParams.ts";
const { PAGINAS_DO_PARCEIRO, PARCEIROS_DO_LINK, redirecionamentosDeParceiro } =
  moduloLinks as typeof import("./links-de-parceiro");
const { resolverOrigem, utmDaBusca } = moduloUtm as typeof import("../hooks/useUtmParams");

const APP = new URL("../app/", import.meta.url);

/** Aplica o redirect como o Next: troca `:pagina` e acrescenta a busca de quem clicou. */
function destinoDe(caminho: string, buscaDoClique = ""): string | null {
  for (const r of redirecionamentosDeParceiro()) {
    const padrao = new RegExp(`^${r.source.replace(/:pagina\(([^)]+)\)/, "(?<pagina>$1)")}$`);
    const m = caminho.match(padrao);
    if (!m) continue;
    const destino = r.destination.replace(":pagina", m.groups?.pagina ?? "");
    return buscaDoClique ? `${destino}&${buscaDoClique}` : destino;
  }
  return null;
}

function creditoDe(destino: string) {
  const url = new URL(destino, "https://www.bestbarbers.app");
  return resolverOrigem(utmDaBusca(url.search), { pathname: url.pathname, search: url.search } as Location);
}

test("toda página da lista existe em src/app", () => {
  for (const pagina of PAGINAS_DO_PARCEIRO) {
    assert.ok(existsSync(new URL(`${pagina}/page.tsx`, APP)), `src/app/${pagina}/page.tsx não existe`);
  }
});

test("o curto é único, em minúsculas e não colide com rota do site", () => {
  const rotas = new Set(readdirSync(APP, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name));
  // Os outros redirecionamentos do next.config.ts (/bio, /quero, /precos…) também ocupam o primeiro nível.
  const config = readFileSync(new URL("../../next.config.ts", import.meta.url), "utf8");
  for (const m of config.matchAll(/source:\s*"\/([a-z0-9-]+)"/g)) rotas.add(m[1]!);
  const publico = new URL("../../public/", import.meta.url);
  if (existsSync(publico)) for (const nome of readdirSync(publico)) rotas.add(nome);
  const vistos = new Set<string>();
  for (const p of PARCEIROS_DO_LINK) {
    assert.match(p.curto, /^[a-z0-9]+(-[a-z0-9]+)*$/, `curto inválido: ${p.curto}`);
    assert.ok(!rotas.has(p.curto), `/${p.curto} já é uma rota do site`);
    assert.ok(!vistos.has(p.curto), `curto repetido: ${p.curto}`);
    vistos.add(p.curto);
  }
});

test("o destino credita o parceiro, mesmo com o fbclid do Instagram", () => {
  for (const p of PARCEIROS_DO_LINK) {
    for (const caminho of [`/${p.curto}`, ...PAGINAS_DO_PARCEIRO.map((pg) => `/${p.curto}/${pg}`)]) {
      const destino = destinoDe(caminho, "fbclid=PAZXh0bgNhZW0CMTEAAaZ&utm_source=ig");
      assert.ok(destino, `${caminho} não redireciona`);
      const pagina = caminho.split("/")[2] ?? p.padrao;
      assert.ok(destino.startsWith(`/${pagina}?`), `${caminho} → ${destino}`);
      const credito = creditoDe(destino);
      assert.equal(credito.originId, p.originId, `${caminho}: origem`);
      assert.equal(credito.originDesc, p.nome, `${caminho}: Descrição da Campanha`);
    }
  }
});

test("página fora da lista não redireciona (vira 404, não um card sem origem)", () => {
  assert.equal(destinoDe("/kaique/v12"), null);
  assert.equal(destinoDe("/kaique/consultoria/plano"), null);
});

test("o /welker e o /caravelli seguem com o destino de antes", () => {
  assert.equal(
    destinoDe("/welker"),
    "/parceiros?source=welker&origin=120004199&odesc=Welker%20Mantalof%20%28Welker%20Barbershop%29",
  );
  assert.equal(
    destinoDe("/caravelli"),
    "/parceiros?source=gustavo-caravelli&origin=120004237&odesc=Gustavo%20Caravelli%20%28Barbearia%20Premium%29",
  );
});
