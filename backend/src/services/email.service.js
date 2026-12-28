// Canal de saída de e-mail (SMTP). Genérico: quem chama monta assunto, texto e anexos.
// Só texto puro (sem HTML, nada a escapar). Configuração em backend/.env.example.
import nodemailer from "nodemailer";

const TIMEOUT_MS = 10_000;
// Um endereço só, sem espaço, quebra de linha ou separador de lista.
const EMAIL = /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[^\s@<>,;:"()[\]\\]+$/;

export function emailValido(email) {
  return typeof email === "string" && email.length <= 254 && EMAIL.test(email);
}

export function emailConfigurado() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM);
}

/**
 * Lança em caso de falha. `erro.naoEnviado === true` garante que o servidor não aceitou a
 * mensagem (pode repetir); sem a marca não dá para saber, e repetir arrisca duplicar.
 */
export async function enviarEmail({ para, assunto, texto, anexos = [], responderPara, cabecalhos }) {
  if (!emailValido(para)) throw Object.assign(new Error("Endereço de e-mail inválido"), { naoEnviado: true });

  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
  const porta = Number(SMTP_PORT) || 587;
  const transporte = nodemailer.createTransport({
    host: SMTP_HOST,
    port: porta,
    secure: porta === 465,
    requireTLS: porta !== 465, // sem STARTTLS a conexão cai antes de mandar a senha
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
    disableFileAccess: true,
    disableUrlAccess: true,
  });

  try {
    await transporte.verify(); // conexão e login: falhou aqui, nada saiu
  } catch (erro) {
    throw Object.assign(erro, { naoEnviado: true });
  }
  try {
    await transporte.sendMail({
      from: SMTP_FROM,
      to: { name: "", address: para },
      subject: String(assunto).replace(/[\r\n]+/g, " "),
      text: texto,
      attachments: anexos,
      ...(responderPara && { replyTo: { name: "", address: responderPara } }),
      ...(cabecalhos && { headers: cabecalhos }),
    });
  } catch (erro) {
    // responseCode = o servidor respondeu recusando.
    if (erro.responseCode) erro.naoEnviado = true;
    throw erro;
  }
}
