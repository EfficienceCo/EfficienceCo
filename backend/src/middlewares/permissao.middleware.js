import { autenticar } from "./auth.middleware.js";
import { PERFIS } from "../config/perfis.js";

export { PERFIS };

export function ehAdminEfficience(req) {
  return req.usuario?.perfil === PERFIS.ADMIN_EFFICIENCE;
}

// O cliente que veio no pedido, com qualquer um dos dois nomes, no corpo ou na query.
export function clienteInformado(req) {
  return (
    req.body?.clienteId ||
    req.body?.cliente_id ||
    req.query?.clienteId ||
    req.query?.cliente_id
  );
}

// Só o admin interno escolhe o cliente; os demais ficam presos ao do próprio token.
export function resolverClienteId(req) {
  return ehAdminEfficience(req) ? clienteInformado(req) : req.usuario?.cliente_id;
}

// O registro é do cliente do usuário (ou quem pede é o admin interno).
export function pertenceAoCliente(req, registro) {
  if (!registro) return false;
  if (ehAdminEfficience(req)) return true;
  return Boolean(registro.cliente_id) && registro.cliente_id === req.usuario?.cliente_id;
}

// Limita a consulta ao cliente do usuário; o admin interno enxerga todos.
export function aplicarIsolamentoCliente(query, req) {
  return ehAdminEfficience(req) ? query : query.eq("cliente_id", req.usuario?.cliente_id);
}

// Retorna um array [autenticar, checker] que pode ser usado diretamente nas rotas.
// Ao passar exigirPerfil(...) numa rota, o autenticar já vem embutido —
// não é necessário declará-lo separadamente.
//
// Uso: router.get('/', exigirPerfil(PERFIS.ADMIN_EFFICIENCE), handler)
//      router.get('/', exigirPerfil(PERFIS.ADMIN_EFFICIENCE, PERFIS.ADMIN_CLIENTE), handler)
export function exigirPerfil(...perfis) {
  return [
    autenticar,
    (req, res, next) => {
      console.log(
        `[permissao.middleware] Perfil requerido: [${perfis.join(", ")}] | Perfil do token: ${req.usuario?.perfil}`,
      );

      if (!perfis.includes(req.usuario.perfil)) {
        console.log(
          `[permissao.middleware] Acesso negado — perfil '${req.usuario.perfil}' não autorizado`,
        );
        return res
          .status(403)
          .json({ erro: "Acesso negado: perfil sem permissão" });
      }

      return next();
    },
  ];
}
