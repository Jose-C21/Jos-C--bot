import config from "../config.js"
import { buildUserMentionJid } from "../core/ratelimit.js"
import { buscarPorMensaje, resolver, clavesDe, esAdmin, dig, sc, signature } from "../core/presentacion.js"

export default async function aprobar(sock, msg, { command = "aprobar", isOwner = false } = {}) {
  const chatId = msg?.key?.remoteJid
  if (!chatId || !String(chatId).endsWith("@g.us")) return

  const aprobando = /^aprobar$/i.test(command)
  const claves = clavesDe(sock, msg)

  let autorizado = !!isOwner || !!msg.key?.fromMe
  if (!autorizado) {
    try { autorizado = await esAdmin(sock, chatId, claves) } catch {}
  }
  if (!autorizado) return

  const adminJid = buildUserMentionJid(sock, msg)
  const adminTag = `@${dig(adminJid)}`
  const responder = (text, mentions) => sock.sendMessage(chatId, { text, mentions }, { quoted: msg })
  const reaccion = (emoji) => sock.sendMessage(chatId, { react: { text: emoji, key: msg.key } }).catch(() => {})

  const p = config.prefix || "."
  const id = msg.message?.extendedTextMessage?.contextInfo?.stanzaId
  const entry = id ? buscarPorMensaje(id) : null

  if (!entry) {
    return responder(
      `⚠️ ${adminTag}\n\n` +
      `-┊ ${sc("responde a una presentacion con")} *${p}aprobar* ${sc("o")} *${p}rechazar*\n\n` +
      signature(),
      [adminJid]
    )
  }

  if (entry.estado !== "pendiente") {
    const quien = entry.porJid ? `@${dig(entry.porJid)}` : sc("otro admin")
    return responder(
      `⚠️ ${adminTag}\n\n` +
      `-┊ ${sc("esta presentacion ya fue")} *${sc(entry.estado === "aprobado" ? "aprobada" : "rechazada")}* ${sc("por")} ${quien}\n\n` +
      signature(),
      [adminJid, ...(entry.porJid ? [entry.porJid] : [])]
    )
  }

  resolver(entry, aprobando ? "aprobado" : "rechazado", adminJid)

  const tag = `@${dig(entry.jid)}`
  await reaccion(aprobando ? "✅" : "❌")

  if (aprobando) {
    return responder(
      `✅ ${tag}\n\n` +
      `-┊ ${sc("presentacion aprobada por")} ${adminTag}\n` +
      `-┊ ${sc("ya puedes usar")} *${p}saudio* 🔊\n\n` +
      signature(),
      [entry.jid, adminJid]
    )
  }

  return responder(
    `❌ ${tag}\n\n` +
    `-┊ ${sc("tu presentacion fue rechazada por")} ${adminTag}\n` +
    `-┊ ${sc("envia otra con foto real, edad y pais")}\n\n` +
    signature(),
    [entry.jid, adminJid]
  )
}
