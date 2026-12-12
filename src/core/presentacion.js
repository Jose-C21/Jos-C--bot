import fs from "fs"
import path from "path"
import config from "../config.js"
import { buildUserMentionJid, buildUserMentionTag } from "./ratelimit.js"

const DATA_PATH = path.join(process.cwd(), "data", "presentaciones.json")
const MAX_TAGS_ADMINS = 15
const ANTIGUEDAD_MAX_SEG = 120
const AVISO_ESPERA_MS = 2 * 60 * 1000

const SC = {
  a: "ᴀ", b: "ʙ", c: "ᴄ", d: "ᴅ", e: "ᴇ", f: "ꜰ", g: "ɢ", h: "ʜ", i: "ɪ", j: "ᴊ", k: "ᴋ", l: "ʟ", m: "ᴍ",
  n: "ɴ", o: "ᴏ", p: "ᴘ", q: "ǫ", r: "ʀ", s: "ꜱ", t: "ᴛ", u: "ᴜ", v: "ᴠ", w: "ᴡ", x: "x", y: "ʏ", z: "ᴢ"
}

export const sc = (t) =>
  String(t).toLowerCase().normalize("NFD").replace(/[a-z]/g, (c) => SC[c]).normalize("NFC")

export const signature = () =>
  `⟣ ©️ 𝓬𝓸𝓹𝔂𝓻𝓲𝓰𝓱𝓽|𝘑𝘊𝘒𝘡𝘐𝘯𝘧𝘪𝘯𝘪𝘵𝘺𝘓𝘰𝘰𝘱\n> ⟣ 𝗖𝗿𝗲𝗮𝘁𝗼𝗿𝘀 & 𝗗𝗲𝘃: 𝐽𝑜𝑠𝑒 𝐶 - 𝐾𝑎𝑡ℎ𝑦 𝑍`

export const dig = (x) => String(x || "").split("@")[0].split(":")[0].replace(/\D/g, "")

let db = null

function cargar() {
  if (db) return db
  let d = {}
  try { d = JSON.parse(fs.readFileSync(DATA_PATH, "utf8") || "{}") } catch {}
  db = { usuarios: d.usuarios || {}, alias: d.alias || {}, mensajes: d.mensajes || {} }
  return db
}

function guardar() {
  try {
    fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true })
    fs.writeFileSync(DATA_PATH, JSON.stringify(db))
  } catch {}
}

function buscar(claves) {
  const d = cargar()
  for (const k of claves) {
    const e = d.usuarios[k] || d.usuarios[d.alias[k]]
    if (e) return e
  }
  return null
}

export const buscarPorClaves = (claves) => buscar(claves)

export function buscarPorMensaje(id) {
  const d = cargar()
  const k = d.mensajes[id]
  return k ? d.usuarios[k] || null : null
}

export function resolver(entry, estado, porJid) {
  entry.estado = estado
  entry.porJid = porJid
  entry.fecha = Date.now()
  guardar()
}

export function clavesDe(sock, msg, senderNum) {
  const crudos = [msg?.key?.participant, msg?.key?.participantAlt, msg?.participant]
  const chat = msg?.key?.remoteJid
  if (chat && !String(chat).endsWith("@g.us")) crudos.push(chat)
  const salida = []
  const poner = (x) => {
    const d = dig(x)
    if (d && !salida.includes(d)) salida.push(d)
  }
  poner(senderNum)
  const primero = crudos.find(Boolean)
  if (primero && !senderNum) {
    let dec = primero
    try { if (sock?.decodeJid) dec = sock.decodeJid(primero) } catch {}
    poner(dec)
  }
  crudos.forEach(poner)
  return salida
}

function esOwner(claves) {
  const lista = [...(config.owners || []), ...(config.ownersLid || [])].map(String)
  return claves.some((k) => lista.includes(k))
}

export async function esAdmin(sock, chatId, claves) {
  const md = await sock.groupMetadata(chatId)
  return (md?.participants || []).some(
    (p) => p.admin && [p.id, p.lid, p.phoneNumber].some((x) => claves.includes(dig(x)))
  )
}

export async function esAdminGrupo(sock, msg, senderNum) {
  const chatId = msg?.key?.remoteJid
  if (!chatId || !String(chatId).endsWith("@g.us")) return false
  try { return await esAdmin(sock, chatId, clavesDe(sock, msg, senderNum)) } catch { return false }
}

async function adminsDe(sock, chatId) {
  const md = await sock.groupMetadata(chatId)
  const yo = new Set([dig(sock.user?.id), dig(sock.user?.lid)].filter(Boolean))
  return (md?.participants || []).filter(
    (p) => p.admin && ![p.id, p.lid, p.phoneNumber].some((x) => yo.has(dig(x)))
  )
}

export function estadoPresentacion(sock, msg, senderNum) {
  return buscar(clavesDe(sock, msg, senderNum))?.estado || null
}

export function avisoPresentacion(sock, msg, estado, comando = ".saudio") {
  const tag = buildUserMentionTag(sock, msg)
  if (estado === "pendiente") {
    return (
      `⏳ ${tag}\n\n` +
      `-┊ ${sc("tu presentacion aun no ha sido aprobada")}\n` +
      `-┊ ${sc("espera a que un admin la revise")}\n\n` +
      signature()
    )
  }
  if (estado === "rechazado") {
    return (
      `❌ ${tag}\n\n` +
      `-┊ ${sc("tu presentacion fue rechazada")}\n` +
      `-┊ ${sc("envia otra con foto real, edad y pais")}\n\n` +
      signature()
    )
  }
  return (
    `🚫 ${tag}\n\n` +
    `-┊ ${sc("aun no te has presentado")}\n` +
    `-┊ ${sc("envia una foto con tu nombre, edad y pais")}\n` +
    `-┊ ${sc("un admin la aprobara para desbloquear")} *${comando}* 🔒\n\n` +
    signature()
  )
}

export async function mediaDeAutorSinPresentar(sock, msg, senderNum, autorJid) {
  const chatId = msg?.key?.remoteJid
  if (!chatId || !String(chatId).endsWith("@g.us")) return false
  const autor = dig(autorJid)
  if (!autor) return false

  const propias = clavesDe(sock, msg, senderNum)
  if (propias.includes(autor)) return false

  const mio = buscar(propias)
  const suyo = buscar([autor])
  if (mio && suyo && mio === suyo) return false
  if (suyo?.estado === "aprobado") return false

  const yo = [dig(sock.user?.id), dig(sock.user?.lid)].filter(Boolean)
  if (yo.includes(autor) || esOwner([autor])) return false

  try { if (await esAdmin(sock, chatId, [autor])) return false } catch {}
  return true
}

export function avisoMediaAjena(sock, msg, autorJid) {
  const tag = buildUserMentionTag(sock, msg)
  let autor = autorJid
  try { if (sock?.decodeJid) autor = sock.decodeJid(autorJid) } catch {}
  const tagAutor = `@${dig(autor)}`
  return {
    text:
      `🚫 ${tag}\n\n` +
      `-┊ ${tagAutor} ${sc("aun no se ha presentado")}\n` +
      `-┊ ${sc("solo el puede hacer su propio sticker")}\n` +
      `-┊ ${sc("no puedes usar su video, imagen o sticker")}\n\n` +
      signature(),
    mentions: [buildUserMentionJid(sock, msg), autor]
  }
}

function leerMensaje(msg) {
  let m = msg?.message || {}
  let vistaUnica = false
  for (let i = 0; i < 4; i++) {
    const v = m.viewOnceMessage || m.viewOnceMessageV2 || m.viewOnceMessageV2Extension
    if (v?.message) { m = v.message; vistaUnica = true; continue }
    if (m.ephemeralMessage?.message) { m = m.ephemeralMessage.message; continue }
    break
  }
  const img = m.imageMessage || null
  if (img?.viewOnce) vistaUnica = true
  const texto = (img?.caption || m.conversation || m.extendedTextMessage?.text || "").trim()
  return { img, vistaUnica, texto }
}

const normalizar = (t) =>
  " " + String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ") + " "

const dem = (raiz) => [raiz + "o", raiz + "a"]

const PAISES = [
  "argentina", "bolivia", "brasil", "brazil", "chile", "colombia", "costa rica", "cuba", "ecuador",
  "el salvador", "salvador", "espana", "guatemala", "guinea ecuatorial", "honduras", "mexico", "nicaragua",
  "panama", "paraguay", "peru", "puerto rico", "republica dominicana", "dominicana", "uruguay", "venezuela",
  "estados unidos", "eeuu", "ee uu", "usa", "canada", "italia", "francia", "alemania", "portugal",
  "reino unido", "inglaterra", "irlanda", "holanda", "paises bajos", "belgica", "suiza", "austria",
  "suecia", "noruega", "dinamarca", "finlandia", "grecia", "polonia", "rumania", "ucrania", "rusia",
  "turquia", "marruecos", "argelia", "egipto", "nigeria", "angola", "ghana", "kenia", "sudafrica",
  "haiti", "jamaica", "belice", "trinidad", "bahamas", "china", "japon", "corea", "india", "filipinas",
  "indonesia", "tailandia", "vietnam", "taiwan", "pakistan", "israel", "arabia saudita", "emiratos",
  "australia", "nueva zelanda",
  "costarricense", "nicaraguense", "espanol", "espanola", "estadounidense", "boricua",
  ...["honduren", "mexican", "salvadoren", "guatemaltec", "colombian", "venezolan", "ecuatorian", "peruan",
    "bolivian", "chilen", "argentin", "uruguay", "paraguay", "cuban", "dominican", "puertorriquen",
    "brasilen", "panamen", "catrach"].flatMap(dem)
]

const tienePais = (norm) => PAISES.some((p) => norm.includes(" " + p + " "))
const tieneEdad = (t) => /(?<![\d+.,])(?:1[2-9]|[2-7]\d|80)(?![\d:])/.test(t)
const tieneIntento = (norm) => /\b(presento|presentacion|me llamo|mi nombre|soy|tengo|anos)\b/.test(norm)

const ultimoAviso = new Map()

function tiempoMsg(msg) {
  const t = msg?.messageTimestamp
  return t?.toNumber ? t.toNumber() : Number(t?.low ?? t) || 0
}

export async function presentacionWatcher(sock, msg) {
  const chatId = msg?.key?.remoteJid
  if (!chatId || !String(chatId).endsWith("@g.us")) return
  if (msg.key.fromMe || !msg.message) return

  const ts = tiempoMsg(msg)
  if (ts && Date.now() / 1000 - ts > ANTIGUEDAD_MAX_SEG) return

  const { img, vistaUnica, texto } = leerMensaje(msg)
  if (!img && texto.length < 6) return
  if (texto.startsWith(config.prefix || ".")) return

  const claves = clavesDe(sock, msg)
  if (!claves.length || esOwner(claves)) return

  const previo = buscar(claves)
  if (previo && (previo.estado === "aprobado" || previo.estado === "pendiente")) return

  const norm = normalizar(texto)
  const edad = tieneEdad(texto)
  const pais = tienePais(norm)
  const intento = tieneIntento(norm)

  if (img) {
    if (!edad && !pais && !intento) return
  } else if (!(edad && pais)) {
    return
  }

  if (await esAdminGrupo(sock, msg)) return

  const jid = buildUserMentionJid(sock, msg)
  const tag = buildUserMentionTag(sock, msg)
  const base = previo?.clave || claves[0]
  const responder = (text, mentions) => sock.sendMessage(chatId, { text, mentions }, { quoted: msg })

  const enEspera = () => Date.now() - (ultimoAviso.get(base) || 0) < AVISO_ESPERA_MS

  if (vistaUnica) {
    if (enEspera()) return
    ultimoAviso.set(base, Date.now())
    await responder(
      `⚠️ ${tag}\n\n` +
      `-┊ ${sc("las fotos de una sola vista no se aceptan")}\n` +
      `-┊ ${sc("los admins necesitan poder verla para verificar")}\n` +
      `-┊ ${sc("envia tu foto normal con edad y pais")}\n\n` +
      signature(),
      [jid]
    ).catch(() => {})
    return
  }

  const falta = []
  if (!img) falta.push("foto")
  if (!edad) falta.push("edad")
  if (!pais) falta.push("pais")

  if (falta.length) {
    if (enEspera()) return
    ultimoAviso.set(base, Date.now())
    await responder(
      `⚠️ ${tag}\n\n` +
      `-┊ ${sc("tu presentacion esta incompleta")}\n` +
      `-┊ ${sc("falta: " + falta.join(", "))}\n` +
      `-┊ ${sc('ejemplo: foto con texto "juan, 22 años, honduras"')}\n\n` +
      signature(),
      [jid]
    ).catch(() => {})
    return
  }

  const d = cargar()
  let entry = previo
  if (!entry) {
    entry = { clave: base, estado: "", jid, groupId: chatId, claves: [], ids: [], porJid: null, fecha: 0 }
    d.usuarios[base] = entry
  }
  entry.estado = "pendiente"
  entry.jid = jid
  entry.groupId = chatId
  entry.fecha = Date.now()
  entry.porJid = null
  for (const k of claves) {
    if (!entry.claves.includes(k)) entry.claves.push(k)
    if (k !== entry.clave) d.alias[k] = entry.clave
  }
  if (msg.key.id) {
    d.mensajes[msg.key.id] = entry.clave
    entry.ids.push(msg.key.id)
  }
  guardar()

  const p = config.prefix || "."

  await responder(
    `⏳ ${tag}\n\n` +
    `-┊ ${sc("tu presentacion fue recibida")}\n` +
    `-┊ ${sc("solo los admins pueden aprobarla, para evitar")}\n` +
    `-┊ ${sc("presentaciones falsas como imagenes falsas")}\n` +
    `-┊ ${sc("espera a que un admin la revise")} 🔒\n\n` +
    signature(),
    [jid]
  ).catch(() => {})

  let admins = []
  try { admins = (await adminsDe(sock, chatId)).slice(0, MAX_TAGS_ADMINS) } catch {}
  if (!admins.length) return

  const lista = admins.map((a) => `@${dig(a.id)}`).join("\n")
  const enviado = await responder(
    `🛡️ *${sc("nueva presentacion por verificar")}*\n\n` +
    `${lista}\n\n` +
    `-┊ ${sc("presentacion de")} ${tag}\n` +
    `-┊ ${sc("revisen si es real (foto, edad y pais)")}\n` +
    `-┊ ${sc("si es real: respondan a este mensaje con")} *${p}aprobar* ✅\n` +
    `-┊ ${sc("si es falsa: respondan con")} *${p}rechazar* ❌\n` +
    `-┊ ${sc("cualquier admin puede, el primero que lo haga decide")}\n\n` +
    signature(),
    [jid, ...admins.map((a) => a.id)]
  ).catch(() => null)

  if (enviado?.key?.id) {
    d.mensajes[enviado.key.id] = entry.clave
    entry.ids.push(enviado.key.id)
    guardar()
  }
}
