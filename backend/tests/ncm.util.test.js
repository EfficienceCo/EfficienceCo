import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ncmExiste } from "../src/utils/ncm.util.js";

describe("ncm.util", () => {
  it("reconhece NCM vigente da snapshot Siscomex (19059090 da v10)", () => {
    assert.equal(ncmExiste("19059090"), true);
    assert.equal(ncmExiste("01012100"), true);
  });

  it("recusa código inexistente, formato errado e tipo errado", () => {
    assert.equal(ncmExiste("99999999"), false);
    assert.equal(ncmExiste("1905909"), false);
    assert.equal(ncmExiste("190590900"), false);
    assert.equal(ncmExiste("1905.90.90"), false);
    assert.equal(ncmExiste(""), false);
    assert.equal(ncmExiste(19059090), false);
    assert.equal(ncmExiste(null), false);
  });

  it("o catálogo versionado traz a fonte, a data e milhares de códigos", () => {
    const meta = JSON.parse(
      readFileSync(new URL("../src/data/ncm-tipi.json", import.meta.url), "utf8"),
    );
    assert.ok(new Set(meta.codigos).size > 10000);
    assert.match(String(meta.fonte), /Siscomex/i);
    assert.match(String(meta.snapshot), /^\d{4}-\d{2}-\d{2}$/);
  });
});
