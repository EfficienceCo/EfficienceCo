// Assinatura XML-DSig dos eventos eSocial (#ES-8).
// Manual §6.7: Enveloped, RSA-SHA256, SHA-256, C14N, EndCertOnly.

import { DOMParser } from "@xmldom/xmldom";
import { SignedXml } from "xml-crypto";

const ALG_SIG = "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256";
const ALG_DIGEST = "http://www.w3.org/2001/04/xmlenc#sha256";
const ALG_C14N = "http://www.w3.org/TR/2001/REC-xml-c14n-20010315";
const TRANSFORM_ENVELOPED = "http://www.w3.org/2000/09/xmldsig#enveloped-signature";

export class ErroAssinaturaESocial extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = "ErroAssinaturaESocial";
  }
}

function temElementoDeEvento(doc) {
  const filhos = Array.from(doc.documentElement?.childNodes ?? []);
  return filhos.some((node) => node.nodeType === 1 && node.getAttribute?.("Id"));
}

/**
 * Assina o documento <eSocial> inteiro (Manual do Desenvolvedor §6.7): a
 * <Signature> é filha de <eSocial>, logo depois do evento, com Reference URI="".
 */
export function assinarXmlEvento(xmlEvento, { privateKeyPem, certificatePem }) {
  const doc = new DOMParser().parseFromString(xmlEvento, "text/xml");
  const parseError = doc.getElementsByTagName("parsererror");
  if (parseError.length) {
    throw new ErroAssinaturaESocial("XML do evento malformado");
  }
  if (!temElementoDeEvento(doc)) {
    throw new ErroAssinaturaESocial("XML do evento sem elemento com atributo Id");
  }

  const signed = new SignedXml({
    privateKey: privateKeyPem,
    publicCert: certificatePem,
  });
  signed.signatureAlgorithm = ALG_SIG;
  signed.canonicalizationAlgorithm = ALG_C14N;

  signed.addReference({
    xpath: "/*",
    isEmptyUri: true,
    transforms: [TRANSFORM_ENVELOPED, ALG_C14N],
    digestAlgorithm: ALG_DIGEST,
  });

  signed.computeSignature(xmlEvento, { location: { reference: "/*", action: "append" } });

  return signed.getSignedXml();
}
