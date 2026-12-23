import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gerarXmlEvento } from "../src/utils/esocial-xml.util.js";
import { ENTRADAS } from "./fixtures/esocial/entradas.js";

// #798 — os eventos que já existiam continuam gerando o mesmo XML. As
// referências foram geradas pelo gerador da main (d6073e5), antes da #798.
describe("XML de S-2200, S-2299 e S-1200 não muda", () => {
  for (const [codigo, args] of Object.entries(ENTRADAS)) {
    it(codigo, () => {
      const referencia = readFileSync(new URL(`./fixtures/esocial/${codigo}.xml`, import.meta.url), "utf8");
      assert.equal(gerarXmlEvento(codigo, ...args), referencia.replaceAll("\r\n", "\n"));
    });
  }
});
