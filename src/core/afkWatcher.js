

import fs   from "fs"
import path from "path"
import { getSenderJid, jidToNumber } from "../utils/jid.js"

const SIGNATURE =
  "\n\n⟣ ©️ 𝓬𝓸𝓹𝔂𝓻𝓲𝓰𝓱𝓽|𝘑𝘊𝘒𝘡𝘐𝘯𝘧𝘪𝘯𝘪𝘵𝘺𝘓𝘰𝘰𝘱\n> ⟣ 𝗖𝗿𝗲𝗮𝘁𝗼𝗿𝘀 & 𝗗𝗲𝘃: 𝐽𝑜𝑠𝑒 𝐶 - 𝐾𝑎𝑡ℎ𝑦 𝑍"

const DATA_DIR = path.join(process.cwd(), "data")
const AFK_PATH = path.join(DATA_DIR, "afk.json")
const JOSE_IDS = ["50433543542", "111651969888394"]
const KATHY_IDS = ["18057074359", "19580839829625", "50431864641", "12370160128176"]

function readDB() {
  try {
    if (!fs.existsSync(AFK_PATH)) return {}
    return JSON.parse(fs.readFileSync(AFK_PATH, "utf8") || "{}")
  } catch { return {} }
}
function writeDB(db) {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })
    fs.writeFileSync(AFK_PATH, JSON.stringify(db, null, 2))
  } catch {}
}

// ── Helpers ──────────────────────────────────────────────

function tiempoTranscurrido(ts) {
  const diff = Date.now() - ts
  const s = Math.floor(diff / 1000)
  const m = Math.floor(s / 60)
  const h = Math.floor(m / 60)
  const d = Math.floor(h / 24)
  if (d >= 1)  return `${d}d ${h % 24}h`
  if (h >= 1)  return `${h}h ${m % 60}m`
  if (m >= 1)  return `${m}m`
  return "unos segundos"
}

const LN = "┄┄┄┄┄┄┄┄┄┄┄┄┄"
const caja = (titulo, pie, bloques) =>
  `> ⟢ ${titulo} ⟣\n${LN}\n` +
  bloques.map(([ico, tit, val]) => `╭ ${ico} ${tit}\n╰▸ ${val}`).join("\n\n") +
  `\n${LN}\n> ${pie}${SIGNATURE}`

// Normaliza JID — quita device suffix, funciona con @lid y @s.whatsapp.net
function normalizeJid(jid = "") {
  return String(jid).replace(/:[\d]+@/, "@").trim()
}

// Extrae menciones @etiqueta del mensaje (todos los tipos)
function getMenciones(msg) {
  const m = msg?.message || {}
  const inner =
    m?.ephemeralMessage?.message ||
    m?.viewOnceMessageV2?.message ||
    m?.viewOnceMessageV2Extension?.message ||
    m
  return (
    inner?.extendedTextMessage?.contextInfo?.mentionedJid ||
    inner?.imageMessage?.contextInfo?.mentionedJid        ||
    inner?.videoMessage?.contextInfo?.mentionedJid        ||
    inner?.documentMessage?.contextInfo?.mentionedJid     ||
    []
  )
}

// Extrae el JID del autor del mensaje respondido (reply/quote)
function getQuotedSender(msg) {
  const m = msg?.message || {}
  const inner =
    m?.ephemeralMessage?.message ||
    m?.viewOnceMessageV2?.message ||
    m?.viewOnceMessageV2Extension?.message ||
    m
  const ctx =
    inner?.extendedTextMessage?.contextInfo ||
    inner?.imageMessage?.contextInfo        ||
    inner?.videoMessage?.contextInfo        ||
    inner?.documentMessage?.contextInfo
  return ctx?.participant || null
}

// Caché del nombre del grupo (10 min TTL)
const _groupCache = new Map()
async function getGroupName(sock, chatId) {
  const cached = _groupCache.get(chatId)
  if (cached && Date.now() - cached.t < 600_000) return cached.name
  try {
    const md   = await sock.groupMetadata(chatId)
    const name = (md?.subject || "este grupo").trim()
    _groupCache.set(chatId, { name, t: Date.now() })
    return name
  } catch { return "este grupo" }
}

// ── Aviso: alguien mencionó / respondió a un usuario AFK ─

async function enviarAvisoAFK(sock, chatId, entry, quienMencionoJid, groupName) {
  await sock.sendMessage(chatId, {
    text: caja("ᴜꜱᴜᴀʀɪᴏ ᴀᴜꜱᴇɴᴛᴇ", "ᴇꜱᴛᴇ ᴜꜱᴜᴀʀɪᴏ ꜱᴇ ᴇɴᴄᴜᴇɴᴛʀᴀ ᴀꜰᴋ · ᴛᴇ ʀᴇꜱᴘᴏɴᴅᴇʀᴀ ᴀʟ ʀᴇɢʀᴇꜱᴀʀ", [
      ["👤", "𝗨𝘀𝘂𝗮𝗿𝗶𝗼", `@${entry.num}`],
      ["📝", "𝗥𝗮𝘇ó𝗻", entry.razon],
      ["⏳", "𝗔𝘂𝘀𝗲𝗻𝘁𝗲 𝗱𝗲𝘀𝗱𝗲", tiempoTranscurrido(entry.activadoEn)],
      ["🏷️", "𝗚𝗿𝘂𝗽𝗼", groupName]
    ]),
    mentions: [entry.jid, quienMencionoJid]
  }).catch(() => {})
}

// ── Aviso: el usuario AFK volvió ─────────────────────────

async function enviarAvisoVuelta(sock, chatId, entry, userJid, conteo = entry.menciones || 0) {
  const conteoTx = conteo === 0
    ? "Nadie te mencionó durante tu ausencia"
    : `Te mencionaron ${conteo} ${conteo === 1 ? "vez" : "veces"}`

  await sock.sendMessage(chatId, {
    text: caja("ᴅᴇ ᴠᴜᴇʟᴛᴀ ᴇɴ ʟɪɴᴇᴀ", "✅ ʏᴀ ꜱᴇ ᴇɴᴄᴜᴇɴᴛʀᴀ ᴅɪꜱᴘᴏɴɪʙʟᴇ", [
      ["👤", "𝗨𝘀𝘂𝗮𝗿𝗶𝗼", `@${entry.num}`],
      ["⏳", "𝗧𝗶𝗲𝗺𝗽𝗼 𝗔𝗙𝗞", tiempoTranscurrido(entry.activadoEn)],
      ["📝", "𝗠𝗼𝘁𝗶𝘃𝗼", entry.razon],
      ["📢", "𝗠𝗲𝗻𝗰𝗶𝗼𝗻𝗲𝘀", conteoTx]
    ]),
    mentions: [userJid]
  }).catch(() => {})
}

// ── HOOK PRINCIPAL ────────────────────────────────────────

export async function afkWatcher(sock, msg) {
  try {
    const chatId = msg?.key?.remoteJid
    if (!chatId) return false

    // Solo grupos
    if (!String(chatId).endsWith("@g.us")) return false

    // Ignorar mensajes del propio bot
    if (msg.key?.fromMe) return false

    const db = readDB()
    if (Object.keys(db).length === 0) return false

    // JID del que escribe (con decode para LID)
    const senderJid = getSenderJid(msg)
    let decodedSender = senderJid
    try { if (sock?.decodeJid) decodedSender = sock.decodeJid(senderJid) } catch {}
    const normSender = normalizeJid(decodedSender)

    // ─────────────────────────────────────────────────────
    // 1. ¿El que escribe tiene AFK activo EN ESTE GRUPO?
    //    → quitar y avisar que volvió
    // ─────────────────────────────────────────────────────
    let volvioDe = null

    for (const [key, entry] of Object.entries(db)) {
      // Solo entradas de este grupo
      if (entry.groupId !== chatId) continue
      if (normalizeJid(entry.jid) !== normSender) continue

      volvioDe = { ...entry }
      delete db[key]
      if (entry.global && entry.globalId) {
        for (const k2 of Object.keys(db)) {
          if (db[k2].globalId === entry.globalId) {
            volvioDe.menciones = (volvioDe.menciones || 0) + (db[k2].menciones || 0)
            delete db[k2]
          }
        }
      }
      writeDB(db)
      break
    }

    if (volvioDe) {
      await enviarAvisoVuelta(sock, chatId, volvioDe, decodedSender)
      console.log(`[afkWatcher] ${volvioDe.num} volvió en grupo ${chatId} → AFK eliminado`)
      // No hacemos return: el mensaje sigue procesándose normalmente
    }

    // ─────────────────────────────────────────────────────
    // 2. ¿Mencionó o respondió a alguien AFK EN ESTE GRUPO?
    // ─────────────────────────────────────────────────────
    const menciones    = getMenciones(msg)
    const quotedSender = getQuotedSender(msg)

    // Unificar menciones + autor del reply, sin duplicados
    const objetivos = [...new Set([...menciones, ...(quotedSender ? [quotedSender] : [])])]

    if (!objetivos.length) return false

    // Recargar DB (puede haber cambiado en el paso anterior)
    const dbActual = readDB()
    if (Object.keys(dbActual).length === 0) return false

    // Cooldown: 1 aviso por usuario AFK por grupo cada 60 segundos
    global._afkCooldown = global._afkCooldown || {}

    let handled = false
    const groupName = await getGroupName(sock, chatId)

    const kathyEtiqueta =
      KATHY_IDS.includes(jidToNumber(normSender)) &&
      menciones.some(j => JOSE_IDS.includes(jidToNumber(normalizeJid(j))))

    for (const objetivoJid of objetivos) {
      const normObjetivo = normalizeJid(objetivoJid)

      for (const [key, entry] of Object.entries(dbActual)) {
        // Solo entradas de este grupo
        if (entry.groupId !== chatId) continue
        if (normalizeJid(entry.jid) !== normObjetivo) continue

        const coolKey  = `${chatId}:${normalizeJid(entry.jid)}`
        const lastSent = global._afkCooldown[coolKey] || 0

        // Siempre contar la mención/reply en la DB
        const dbCount = readDB()
        if (dbCount[key]) {
          dbCount[key].menciones = (dbCount[key].menciones || 0) + 1
          writeDB(dbCount)
        }

        if (kathyEtiqueta && JOSE_IDS.includes(jidToNumber(normalizeJid(entry.jid)))) break

        // Solo enviar aviso si pasó el cooldown (no spamear)
        if (Date.now() - lastSent < 60_000) break

        global._afkCooldown[coolKey] = Date.now()

        await enviarAvisoAFK(sock, chatId, entry, decodedSender, groupName)
        handled = true

        console.log(`[afkWatcher] Aviso AFK → ${entry.num} | por ${jidToNumber(decodedSender)} | grupo "${groupName}"`)
        break
      }
    }

    return handled

  } catch (e) {
    console.error("[afkWatcher] ERROR:", e)
    return false
  }
}
