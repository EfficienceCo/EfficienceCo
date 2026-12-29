/**
 * Funções comuns do backend (UTIL-1 / #657). Antes eram redeclaradas em vários
 * arquivos e divergiam quando só uma cópia era corrigida. Se for usar em mais de
 * um lugar, é aqui que mora — não redeclare.
 */

/** Remove tudo que não for dígito (CPF, CNPJ, CEP, telefone). */
export function soDigitos(valor) {
  if (valor === null || valor === undefined) return "";
  return String(valor).replace(/\D+/g, "");
}

/**
 * Arredonda para 2 casas. Math.round(x * 100) / 100 sozinho erra a meia-unidade
 * exata: o produto x * 100 "cai para baixo" por erro de representação binária
 * (ex.: 1621 * 0,075 chega como 121.57499999999999 e arredondaria para 121,57 em
 * vez de 121,58 — que é o valor que INSS/RFB e o lote de reconciliação do #437
 * esperam). O nudge de 1 epsilon relativo, afastando de zero, corrige a fronteira
 * .xx5 sem mexer em nenhum outro valor.
 */
export function arredondar(valor) {
  const cents = valor * 100;
  return Math.round(cents + Math.sign(cents) * Number.EPSILON * Math.abs(cents)) / 100;
}

/** Teto de NUMERIC(15,2): acima disso o INSERT estoura e a resposta vira 500. */
export const VALOR_MAXIMO = 9999999999999.99;

/** Veio algo além de nulo, vazio ou só espaços. */
export function valorInformado(valor) {
  return valor !== undefined && valor !== null && String(valor).trim() !== "";
}

/**
 * Inteiro dentro da faixa, ou `null`. Number() exige a string inteira numérica;
 * parseInt aceitaria "7abc", "7.9" e "2026xyz".
 */
export function inteiroNaFaixa(valor, minimo, maximo) {
  const numero = Number(valor);
  return Number.isInteger(numero) && numero >= minimo && numero <= maximo ? numero : null;
}

/** 14 dígitos viram 00.000.000/0000-00; qualquer outra coisa volta como veio. */
export function mascararCnpj(cnpj) {
  const digitos = soDigitos(cnpj);
  if (digitos.length !== 14) return String(cnpj ?? "");
  return `${digitos.slice(0, 2)}.${digitos.slice(2, 5)}.${digitos.slice(5, 8)}/${digitos.slice(8, 12)}-${digitos.slice(12)}`;
}

/** Campos de `campos` ausentes, nulos ou vazios no `body`. */
export function camposFaltando(body, campos) {
  return campos.filter(
    (campo) => body[campo] === undefined || body[campo] === null || body[campo] === "",
  );
}

/** Sanitiza um segmento de nome de arquivo: sem acento, minúsculo, só [a-z0-9_.-]. */
export function sanitizarNomeArquivo(nome) {
  return String(nome ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_.-]/g, "");
}

/** Texto da primeira `<tag>…</tag>` do XML (aceita atributos), ou null se não houver. */
export function extrairTag(xml, tag) {
  const re = new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, "i");
  const match = xml.match(re);
  return match ? match[1].trim() : null;
}

export function chaveMes(ano, mes) {
  return `${ano}-${String(mes).padStart(2, "0")}`;
}

/** Inteiro (número ou string só de dígitos); `null` para qualquer outra coisa. */
export function inteiroEstrito(valor) {
  if (typeof valor === "string" && !/^\d+$/.test(valor.trim())) return null;
  if (typeof valor !== "string" && typeof valor !== "number") return null;
  const numero = Number(valor);
  return Number.isInteger(numero) ? numero : null;
}

/** Número finito >= 0 (número ou string decimal com ponto); `null` para o resto. */
export function numeroNaoNegativo(valor) {
  if (typeof valor === "string") {
    const normalizado = valor.trim();
    if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalizado)) return null;
    valor = normalizado;
  } else if (typeof valor !== "number") {
    return null;
  }

  const numero = Number(valor);
  return Number.isFinite(numero) && numero >= 0 ? numero : null;
}

/** Normalização e validação de CPF (dígitos verificadores). */
export function normalizarCpf(valor) {
  if (valor === null || valor === undefined || valor === "") return "";
  if (typeof valor === "number" && Number.isFinite(valor)) {
    return String(Math.trunc(valor)).replace(/\D/g, "");
  }
  if (typeof valor === "string") {
    return valor.replace(/\D/g, "");
  }
  return "";
}

export function cpfValido(cpf) {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) {
    return false;
  }

  const calcularDigito = (quantidade) => {
    const soma = cpf
      .slice(0, quantidade)
      .split("")
      .reduce((total, digito, indice) => total + Number(digito) * (quantidade + 1 - indice), 0);
    const resto = (soma * 10) % 11;
    return resto === 10 ? 0 : resto;
  };

  return calcularDigito(9) === Number(cpf[9]) && calcularDigito(10) === Number(cpf[10]);
}

/**
 * CNPJ numérico (14 dígitos) com dígitos verificadores. Recebe só dígitos
 * (use soDigitos antes). shortcut: CNPJ alfanumérico fora do escopo, tratar na sprint própria.
 */
export function cnpjValido(cnpj) {
  if (!/^\d{14}$/.test(cnpj) || /^(\d)\1{13}$/.test(cnpj)) {
    return false;
  }

  const calcularDigito = (quantidade) => {
    let peso = quantidade - 7;
    let soma = 0;
    for (let i = 0; i < quantidade; i += 1) {
      soma += Number(cnpj[i]) * peso;
      peso = peso === 2 ? 9 : peso - 1;
    }
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };

  return calcularDigito(12) === Number(cnpj[12]) && calcularDigito(13) === Number(cnpj[13]);
}

/**
 * Dígito verificador da chave de acesso da NF-e (módulo 11, pesos 2–9 da
 * direita para a esquerda nos 43 primeiros dígitos). Recebe 44 dígitos.
 * CNPJ alfanumérico na chave fica fora desta sprint.
 */
export function chaveNfeDvValido(chave) {
  if (!/^\d{44}$/.test(chave)) return false;
  const pesos = [2, 3, 4, 5, 6, 7, 8, 9];
  let soma = 0;
  for (let i = 0; i < 43; i += 1) {
    soma += Number(chave[42 - i]) * pesos[i % 8];
  }
  const resto = soma % 11;
  const dv = resto < 2 ? 0 : 11 - resto;
  return Number(chave[43]) === dv;
}

/**
 * Slot 7–20 da chave SEFAZ: CNPJ (14) ou CPF com zeros à esquerda (11 → 14).
 * O campo da nota não é padado; só a chave leva `000`+CPF (NFE-5 / NFE-7).
 */
export function documentoNaChaveNfe(doc) {
  if (typeof doc !== "string") return null;
  if (/^\d{14}$/.test(doc)) return doc;
  if (/^\d{11}$/.test(doc)) return doc.padStart(14, "0");
  return null;
}
