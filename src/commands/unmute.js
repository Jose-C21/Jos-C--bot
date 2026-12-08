// src/commands/unmute.js
import fs from "fs"
import path from "path"
import config from "../config.js"
import { getSenderJid, jidToNumber } from "../utils/jid.js"

const MUTE_LIMITE = 15
const MUTE_AVISO_1 = 8
const MUTE_AVISO_2 = 13

const MUTE_SIG =
  "\n\n⟣ ©️ 𝓬𝓸𝓹𝔂𝓻𝓲𝓰𝓱𝓽|𝘑𝘊𝘒𝘡𝘐𝘯𝘧𝘪𝘯𝘪𝘵𝘺𝘓𝘰𝘰𝘱\n> ⟣ 𝗖𝗿𝗲𝗮𝘁𝗼𝗿𝘀 & 𝗗𝗲𝘃: 𝐽𝑜𝑠𝑒 𝐶 - 𝐾𝑎𝑡ℎ𝑦 𝑍"

const MUTE_LN = "┄┄┄┄┄┄┄┄┄┄┄┄┄"

const MUTE_SC = {
  a: "ᴀ", b: "ʙ", c: "ᴄ", d: "ᴅ", e: "ᴇ", f: "ꜰ", g: "ɢ", h: "ʜ", i: "ɪ",
  j: "ᴊ", k: "ᴋ", l: "ʟ", m: "ᴍ", n: "ɴ", o: "ᴏ", p: "ᴘ", q: "ǫ", r: "ʀ",
  s: "s", t: "ᴛ", u: "ᴜ", v: "ᴠ", w: "ᴡ", x: "x", y: "ʏ", z: "ᴢ",
  á: "á", é: "é", í: "í", ó: "ó", ú: "ú", ñ: "ñ"
}

const muteSc = (t = "") =>
  String(t).toLowerCase().split("").map((ch) => MUTE_SC[ch] || ch).join("")

const muteCaja = (titulo, pie, bloques) =>
  `> ⟢ ${titulo} ⟣\n${MUTE_LN}\n` +
  bloques.map(([ico, tit, val]) => `╭ ${ico} ${muteSc(tit)}\n╰▸ ${val}`).join("\n\n") +
  `\n${MUTE_LN}\n> ${muteSc(pie)}${MUTE_SIG}`

const muteBarra = (n, total = MUTE_LIMITE) => {
  const llenos = Math.max(0, Math.min(total, n))
  return `${"▰".repeat(llenos)}${"▱".repeat(total - llenos)} ${llenos}/${total}`
}

const muteTag = (num) => `@${String(num)}`

const avisoUnmute = (usuario, por) =>
  muteCaja("𝗨𝗡𝗠𝗨𝗧𝗘 𝗔𝗖𝗧𝗜𝗩𝗔𝗗𝗢", "ya puede escribir con normalidad", [
    ["👤", "usuario", muteTag(usuario)],
    ["👮", "acción de", muteTag(por)]
  ])

const avisoNoMuteado = (usuario, por) =>
  muteCaja("𝗡𝗢 𝗘𝗦𝗧𝗔́ 𝗠𝗨𝗧𝗘𝗔𝗗𝗢", "no hay nada que desmutear", [
    ["👤", "usuario", muteTag(usuario)],
    ["👮", "solicitado por", muteTag(por)]
  ])

const avisoProtegido = (usuario, por, rol, accion = "mutear") =>
  muteCaja("𝗨𝗦𝗨𝗔𝗥𝗜𝗢 𝗣𝗥𝗢𝗧𝗘𝗚𝗜𝗗𝗢", `no puedes ${accion} a un ${rol}`, [
    ["👤", "usuario", muteTag(usuario)],
    ["👮", "solicitado por", muteTag(por)]
  ])

const avisoSinObjetivo = (por, accion = "mutear") =>
  muteCaja("𝗙𝗔𝗟𝗧𝗔 𝗨𝗡 𝗨𝗦𝗨𝗔𝗥𝗜𝗢", `no se pudo ${accion}`, [
    ["👮", "solicitado por", muteTag(por)],
    ["💡", "cómo usarlo", `responde al mensaje o menciona al usuario que quieres ${accion}`]
  ])

const avisoSoloAdmins = (por) =>
  muteCaja("𝗦𝗜𝗡 𝗣𝗘𝗥𝗠𝗜𝗦𝗢", "solo admins u owner", [
    ["👮", "solicitado por", muteTag(por)],
    ["🔒", "requisito", "ser admin del grupo u owner"]
  ])

const avisoSoloGrupos = () =>
  muteCaja("𝗦𝗢𝗟𝗢 𝗚𝗥𝗨𝗣𝗢𝗦", "usa este comando dentro de un grupo", [
    ["🚫", "restricción", "este comando no funciona en privado"]
  ])


const MUTE_PATH = path.join(process.cwd(), "data", "mute.json")

function ensureDB() {
  const dir = path.dirname(MUTE_PATH)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  if (!fs.existsSync(MUTE_PATH)) fs.writeFileSync(MUTE_PATH, "{}")
}

function readDB() {
  try {
    ensureDB()
    return JSON.parse(fs.readFileSync(MUTE_PATH, "utf8") || "{}")
  } catch {
    return {}
  }
}

function writeDB(db) {
  ensureDB()
  fs.writeFileSync(MUTE_PATH, JSON.stringify(db, null, 2))
}

function isOwnerNumber(num) {
  const owners = (config.owners || []).map(String)
  const ownersLid = (config.ownersLid || []).map(String)
  const s = String(num)
  return owners.includes(s) || ownersLid.includes(s)
}

function getTargetFromMessage(msg) {
  const ctx = msg.message?.extendedTextMessage?.contextInfo
  let targetJid = ctx?.participant
  if (!targetJid && ctx?.mentionedJid?.length) targetJid = ctx.mentionedJid[0]
  return targetJid || null
}

export default async function unmute(sock, msg, { isOwner }) {
  const chatId = msg?.key?.remoteJid
  if (!chatId) return

  const isGroup = String(chatId).endsWith("@g.us")
  if (!isGroup) {
    await sock.sendMessage(chatId, { text: avisoSoloGrupos() }, { quoted: msg })
    return
  }

  // sender
  const senderJidRaw = getSenderJid(msg)
  let senderJid = senderJidRaw
  try { if (sock?.decodeJid) senderJid = sock.decodeJid(senderJidRaw) } catch {}
  const senderNum = jidToNumber(senderJid) || jidToNumber(senderJidRaw)

  const targetJid = getTargetFromMessage(msg)
  if (!targetJid) {
    await sock.sendMessage(chatId, { text: avisoSinObjetivo(senderNum, "desmutear"), mentions: [senderJid] }, { quoted: msg })
    return
  }

  // target
  let decodedTarget = targetJid
  try { if (sock?.decodeJid) decodedTarget = sock.decodeJid(targetJid) } catch {}
  const targetNum = jidToNumber(decodedTarget) || jidToNumber(targetJid)
  const keyNum = String(targetNum)

  // metadata para admin checks
  const md = await sock.groupMetadata(chatId)
  const parts = md?.participants || []

  // ✅ sender admin check robusto (por número)
  const senderP = parts.find(p => String(jidToNumber(p.id)) === String(senderNum))
  const senderIsAdmin = senderP?.admin === "admin" || senderP?.admin === "superadmin"

  // Si no es owner, debe ser admin
  if (!isOwner && !senderIsAdmin) {
    await sock.sendMessage(chatId, { text: avisoSoloAdmins(senderNum), mentions: [senderJid] }, { quoted: msg })
    return
  }

  // ✅ target admin check robusto (por número)
  const targetP = parts.find(p => String(jidToNumber(p.id)) === String(targetNum))
  const targetIsAdmin = targetP?.admin === "admin" || targetP?.admin === "superadmin"

  // ✅ Admin NO puede desmutear admins
  if (targetIsAdmin && !isOwner) {
    await sock.sendMessage(chatId, { text: avisoProtegido(targetNum, senderNum, "admin", "desmutear"), mentions: [decodedTarget, senderJid] }, { quoted: msg })
    return
  }

  // ✅ owners: nadie debería mutearlos, pero si por error quedaron en JSON:
  // solo owner puede limpiar
  if (isOwnerNumber(targetNum) && !isOwner) {
    await sock.sendMessage(chatId, { text: avisoProtegido(targetNum, senderNum, "owner", "desmutear"), mentions: [decodedTarget, senderJid] }, { quoted: msg })
    return
  }

  const db = readDB()
  const list = db[chatId] || []

  const idx = list.indexOf(keyNum)
  if (idx === -1) {
    await sock.sendMessage(chatId, { text: avisoNoMuteado(keyNum, senderNum), mentions: [decodedTarget || targetJid, senderJid] }, { quoted: msg })
    return
  }

  list.splice(idx, 1)

  if (list.length === 0) delete db[chatId]
  else db[chatId] = list

  writeDB(db)

  const mentionJid = decodedTarget || targetJid

  await sock.sendMessage(chatId, {
    text: avisoUnmute(keyNum, senderNum),
    mentions: [mentionJid, senderJid]
  }, { quoted: msg })
}
