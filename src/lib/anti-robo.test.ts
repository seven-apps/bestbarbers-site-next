/**
 * Anti-robô dos formulários (21/Dez/26): os pares de dono e barbearia que o robô mandou ao /curso-assinatura de 29/11
 * a 21/12 (texto gerado por ele, não dado de cliente) têm de cair; nome de gente, não.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { motivoDeRobo, nomesDeRobo, textoAleatorio, TEMPO_MINIMO_MS } from "./anti-robo.ts";

/** [barbearia (o Name do contato), dono] de 11 dos 15 cards do robô, lidos no Ploomes em 21/12. */
const PARES_DO_ROBO: Array<[string, string]> = [
  ["QesjhakaoiNpraErjExwFw", "boCdYIgrjIXFbPxfrghf"],
  ["OwVuKRbxcmUTPvGraXYhSG", "EtDJLdRVaPmviWyJzXdWNYtk"],
  ["hqACrEHOOeiNfDxvMERpPazv", "vnKAasTjyJCJsIPsevjJFxlr"],
  ["ZiPHwKcKrBSGKUMhWgKC", "AXQuhxPzHtpdCQUoztEc"],
  ["bNRSSsiVhyrLnpvfmTjfZJHs", "PDCaaRVHMLKhGcektggAqC"],
  ["yibwgJxlokFcDnQWclUnk", "WRoSjztgJxVEffKdlfBvqQ"],
  ["ldobJgqyacfnSZPtWs", "bkLvMmyJLsoeJMIVUrZXo"],
  ["qCidiFsBHbkAmuZCzdzUzGkX", "kznTqwkQcEphGwBi"],
  ["QoOhkJmpLWQmbNLcg", "wRdCDPZJRCXdIoOj"],
  ["meeTkdDgMwHkXRstfW", "kfLnfyVukVTBVKAvzmK"],
  ["YHXDzXrahfjWRpemoe", "VDuVRfopdKGIcAjnE"],
];

const NOMES_DE_GENTE = [
  "João da Silva", "Zé", "Barbearia do Zé", "Carlos", "BARBEARIA DO JOAO", "barbearia", "BarbeariaPremium",
  "McDonald", "JoãoPedroSilva", "Studio 21", "Dom Barber", "D'Angelo", "Barber Shop Premium", "BarberShop",
];

test("os 11 pares do robô caem pela regra do nome", () => {
  for (const [barbearia, dono] of PARES_DO_ROBO) {
    assert.ok(textoAleatorio(barbearia), barbearia);
    assert.ok(textoAleatorio(dono), dono);
    assert.ok(nomesDeRobo(dono, barbearia), `${dono} / ${barbearia}`);
  }
});

test("nome de gente não é aleatório", () => {
  for (const nome of NOMES_DE_GENTE) assert.equal(textoAleatorio(nome), false, nome);
});

test("um campo só em CamelCase não basta: precisa de dono E barbearia", () => {
  assert.equal(textoAleatorio("BarberShopPremium"), true);
  assert.equal(nomesDeRobo("João", "BarberShopPremium"), false);
  assert.equal(nomesDeRobo("VDuVRfopdKGIcAjnE", "Barbearia do Zé"), false);
  assert.equal(nomesDeRobo(undefined, "YHXDzXrahfjWRpemoe"), false);
});

test("motivoDeRobo: nome, isca e pressa; gente passa", () => {
  const gente = { dono: "Zé da Silva", barbearia: "Barbearia do Zé", iscaPreenchida: false, msDesdeAbertura: 45_000 };
  assert.equal(motivoDeRobo(gente), null);
  assert.equal(motivoDeRobo({ ...gente, dono: "VDuVRfopdKGIcAjnE", barbearia: "YHXDzXrahfjWRpemoe" }), "nome-aleatorio");
  assert.equal(motivoDeRobo({ ...gente, iscaPreenchida: true }), "campo-isca");
  assert.equal(motivoDeRobo({ ...gente, msDesdeAbertura: TEMPO_MINIMO_MS - 1 }), "rapido-demais");
  assert.equal(motivoDeRobo({ ...gente, msDesdeAbertura: TEMPO_MINIMO_MS }), null);
  assert.equal(motivoDeRobo({ ...gente, msDesdeAbertura: null }), null, "sem saber quando abriu, não conta como pressa");
});
