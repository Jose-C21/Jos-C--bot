import fs from "fs"
import path from "path"
import { getSenderJid } from "../utils/jid.js"

const JOSE_IDS = ["50433543542", "111651969888394"]
const PERSONAS = [
  { nombre: "Kathy", ids: ["18057074359", "19580839829625"] },
  { nombre: "Liam", ids: ["50431864641", "12370160128176"] }
]
const ESPERA_MS = 2 * 1000
const JOSE_PRIVADOS = ["50433543542@s.whatsapp.net", "111651969888394@lid"]

const SIGNATURE =
  "\n\n⟣ ©️ 𝓬𝓸𝓹𝔂𝓻𝓲𝓰𝓱𝓽|𝘑𝘊𝘒𝘡𝘐𝘯𝘧𝘪𝘯𝘪𝘵𝘺𝘓𝘰𝘰𝘱\n> ⟣ 𝗖𝗿𝗲𝗮𝘁𝗼𝗿𝘀 & 𝗗𝗲𝘃: 𝐽𝑜𝑠𝑒 𝐶 - 𝐾𝑎𝑡ℎ𝑦 𝑍"

const AFK_PATH = path.join(process.cwd(), "data", "afk.json")

const SC = {
  a: "ᴀ", b: "ʙ", c: "ᴄ", d: "ᴅ", e: "ᴇ", f: "ꜰ", g: "ɢ", h: "ʜ", i: "ɪ", j: "ᴊ", k: "ᴋ", l: "ʟ", m: "ᴍ",
  n: "ɴ", o: "ᴏ", p: "ᴘ", q: "ǫ", r: "ʀ", s: "ꜱ", t: "ᴛ", u: "ᴜ", v: "ᴠ", w: "ᴡ", x: "x", y: "ʏ", z: "ᴢ"
}
const sc = (t) => String(t).toLowerCase().normalize("NFD").replace(/[a-z]/g, (c) => SC[c]).normalize("NFC")

const LN = "┄┄┄┄┄┄┄┄┄┄┄┄┄"
const caja = (titulo, pie, bloques) =>
  `> ⟢ ${titulo} ⟣\n${LN}\n` +
  bloques.map(([ico, tit, val]) => `╭ ${ico} ${tit}\n╰▸ ${val}`).join("\n\n") +
  `\n${LN}\n> ${pie}${SIGNATURE}`

const digitos = (j) => String(j || "").split("@")[0].split(":")[0].replace(/\D/g, "")
const corto = (v, n) => String(v || "").replace(/\s+/g, " ").trim().slice(0, n)

function tiempoTranscurrido(ts) {
  const s = Math.floor((Date.now() - ts) / 1000)
  const m = Math.floor(s / 60)
  const h = Math.floor(m / 60)
  const d = Math.floor(h / 24)
  if (d >= 1) return `${d}d ${h % 24}h`
  if (h >= 1) return `${h}h ${m % 60}m`
  if (m >= 1) return `${m}m`
  return "unos segundos"
}

function leer(msg) {
  let m = msg?.message || {}
  for (let i = 0; i < 4; i++) {
    const w = m.ephemeralMessage || m.viewOnceMessage || m.viewOnceMessageV2 || m.viewOnceMessageV2Extension || m.documentWithCaptionMessage
    if (w?.message) { m = w.message; continue }
    break
  }
  const nodo = m.extendedTextMessage || m.imageMessage || m.videoMessage || m.documentMessage || m.stickerMessage || m.audioMessage || null
  const menciones = nodo?.contextInfo?.mentionedJid || []
  const texto =
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    ""
  let tipo = ""
  if (m.imageMessage) tipo = "🖼️ Imagen"
  else if (m.videoMessage) tipo = "🎬 Video"
  else if (m.stickerMessage) tipo = "💟 Sticker"
  else if (m.audioMessage) tipo = "🎤 Audio"
  else if (m.documentMessage) tipo = "📎 Documento"
  return { menciones, texto, tipo }
}

function afkDeJose(chatId) {
  try {
    const db = JSON.parse(fs.readFileSync(AFK_PATH, "utf8") || "{}")
    return (
      Object.values(db).find(
        (e) => e?.groupId === chatId && (JOSE_IDS.includes(digitos(e.jid)) || JOSE_IDS.includes(digitos(e.num)))
      ) || null
    )
  } catch {
    return null
  }
}

async function nombreGrupo(sock, chatId) {
  try {
    const md = await sock.groupMetadata(chatId)
    return (md?.subject || "este grupo").trim()
  } catch {
    return "este grupo"
  }
}

async function destinosJose(sock, chatId) {
  const destinos = []
  try {
    const md = await sock.groupMetadata(chatId)
    const p = (md?.participants || []).find((x) => [x.id, x.lid, x.phoneNumber].some((v) => JOSE_IDS.includes(digitos(v))))
    if (p?.id) destinos.push(p.id)
    if (p?.phoneNumber && !destinos.includes(p.phoneNumber)) destinos.push(p.phoneNumber)
  } catch {}
  for (const d of JOSE_PRIVADOS) if (!destinos.includes(d)) destinos.push(d)
  return destinos
}

const horaActual = () =>
  new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "America/Tegucigalpa" })

export async function kathyWatcher(sock, msg) {
  try {
    const chatId = msg?.key?.remoteJid
    if (!chatId || !String(chatId).endsWith("@g.us")) return false
    if (msg.key?.fromMe || !msg.message) return false

    const crudo = getSenderJid(msg)
    let decodificado = crudo
    try { if (sock?.decodeJid) decodificado = sock.decodeJid(crudo) } catch {}
    const ids = [crudo, decodificado, msg.key?.participantAlt].map(digitos).filter(Boolean)
    const persona = PERSONAS.find((p) => ids.some((d) => p.ids.includes(d)))
    if (!persona) return false

    const { menciones, texto, tipo } = leer(msg)
    if (!menciones.some((j) => JOSE_IDS.includes(digitos(j)))) return false

    global._kathyAviso = global._kathyAviso || new Set()
    const idMsg = msg.key?.id
    if (idMsg) {
      if (global._kathyAviso.has(idMsg)) return false
      global._kathyAviso.add(idMsg)
      if (global._kathyAviso.size > 200) global._kathyAviso.delete(global._kathyAviso.values().next().value)
    }

    const afk = afkDeJose(chatId)
    const grupo = await nombreGrupo(sock, chatId)

    const limpio = corto(
      texto.replace(/@(\d{6,})/g, (_, d) => {
        if (JOSE_IDS.includes(d)) return "@Jose"
        const otra = PERSONAS.find((p) => p.ids.includes(d))
        return otra ? `@${otra.nombre}` : `@${d}`
      }),
      300
    )
    const cuerpo = `${tipo}${tipo && limpio ? " · " : ""}${limpio ? `"${limpio}"` : ""}` || "(sin texto)"

    const bloquesPrivado = [
      ["🏷️", "𝗚𝗿𝘂𝗽𝗼", grupo],
      ["💬", "𝗠𝗲𝗻𝘀𝗮𝗷𝗲", cuerpo],
      afk ? ["🌙", "𝗧𝘂 𝗔𝗙𝗞", corto(afk.razon, 200)] : ["🕐", "𝗛𝗼𝗿𝗮", horaActual()]
    ]
    const textoPrivado = caja(
      sc(`${persona.nombre} te busca`),
      afk ? sc(`le enviaré tu razón a ${persona.nombre} en ${Math.round(ESPERA_MS / 1000)} segundos`) : sc(`${persona.nombre} te etiquetó en el grupo`),
      bloquesPrivado
    )

    for (const destino of await destinosJose(sock, chatId)) {
      try {
        await sock.sendMessage(destino, { text: textoPrivado })
        console.log("[kathyWatcher] privado enviado a", destino)
        break
      } catch (e) {
        console.error("[kathyWatcher] no pude escribir al privado:", destino, e?.message || e)
      }
    }

    await sock.sendMessage(chatId, {
      text: caja(sc("escaneando"), sc("analizando tu mensaje"), [["🔎", "𝗘𝘀𝘁𝗮𝗱𝗼", "Escaneando mensaje.."]])
    }, { quoted: msg }).catch((e) => {
      console.error("[kathyWatcher] no pude responder en el grupo:", e?.message || e)
    })

    setTimeout(async () => {
      try {
        const afkAhora = afkDeJose(chatId)
        const pie = sc("ya le avisé a jose en su privado")
        const respuesta = afkAhora
          ? caja(sc("jose está ausente"), pie, [
              ["📝", "𝗥𝗮𝘇ó𝗻", corto(afkAhora.razon, 200)],
              ["⏳", "𝗔𝘂𝘀𝗲𝗻𝘁𝗲 𝗱𝗲𝘀𝗱𝗲", tiempoTranscurrido(afkAhora.activadoEn)]
            ])
          : caja(sc("contactando a jose"), pie, [["📞", "𝗘𝘀𝘁𝗮𝗱𝗼", "Contactando a Jose, espera unos minutos.."]])
        await sock.sendMessage(chatId, { text: respuesta }, { quoted: msg })
      } catch (e) {
        console.error("[kathyWatcher] no pude enviar la segunda respuesta:", e?.message || e)
      }
    }, ESPERA_MS)

    console.log(`[kathyWatcher] ${persona.nombre} etiquetó a Jose en "${grupo}" | AFK: ${afk ? "si" : "no"}`)
    return true
  } catch (e) {
    console.error("[kathyWatcher] ERROR:", e)
    return false
  }
}
