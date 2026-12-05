import config from "../config.js"
import { buildUserMentionJid } from "../core/ratelimit.js"
import { buscarPorMensaje, buscarPorClaves, resolver, esAdmin, dig, sc, signature } from "../core/presentacion.js"

export default async function revocar(sock, msg, { isOwner = false } = {}) {
  const chatId = msg?.key?.remoteJid
  if (!chatId || !String(chatId).endsWith("@g.us")) return

  const ctx = msg.message?.extendedTextMessage?.contextInfo || {}
  const crudos = [msg.key?.participant, msg.key?.participantAlt, msg.participant].filter(Boolean)
  const claves = []
  for (const j of crudos) {
    let dec = j
    try { if (sock?.decodeJid) dec = sock.decodeJid(j) } catch {}
    for (const x of [j, dec]) {
      const d = dig(x)
      if (d && !claves.includes(d)) claves.push(d)
    }
  }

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

  let entry = ctx.stanzaId ? buscarPorMensaje(ctx.stanzaId) : null
  if (!entry) {
    const objetivos = [ctx.participant, ...(ctx.mentionedJid || [])].filter(Boolean)
    for (const j of objetivos) {
      const ks = []
      let dec = j
      try { if (sock?.decodeJid) dec = sock.decodeJid(j) } catch {}
      for (const x of [j, dec]) {
        const d = dig(x)
        if (d && !ks.includes(d)) ks.push(d)
      }
      entry = buscarPorClaves(ks)
      if (entry) break
    }
  }

  if (!entry) {
    return responder(
      `⚠️ ${adminTag}\n\n` +
      `-┊ ${sc("responde a un mensaje del miembro o etiquetalo con")} *${p}revocar*\n` +
      `-┊ ${sc("solo funciona con miembros que fueron aprobados")}\n\n` +
      signature(),
      [adminJid]
    )
  }

  if (entry.estado !== "aprobado") {
    const tag = `@${dig(entry.jid)}`
    return responder(
      `⚠️ ${adminTag}\n\n` +
      `-┊ ${tag} ${sc("no esta aprobado")}\n` +
      `-┊ ${sc("estado actual")}: *${sc(entry.estado || "sin presentacion")}*\n\n` +
      signature(),
      [adminJid, entry.jid]
    )
  }

  resolver(entry, "rechazado", adminJid)

  const tag = `@${dig(entry.jid)}`
  await reaccion("🔒")
  return responder(
    `🔒 ${tag}\n\n` +
    `-┊ ${sc("tu aprobacion fue retirada por")} ${adminTag}\n` +
    `-┊ ${sc("ya no puedes usar")} *${p}saudio*\n` +
    `-┊ ${sc("envia otra presentacion con foto real, edad y pais")}\n\n` +
    signature(),
    [entry.jid, adminJid]
  )
}
