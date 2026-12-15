import fs from "fs"
import path from "path"
import { spawn } from "child_process"
import { randomBytes } from "crypto"
import webp from "node-webpmux"
import {
  proto,
  prepareWAMessageMedia,
  generateMessageIDV2,
  downloadContentFromMessage
} from "baileys"
import { buildUserMentionJid, buildUserMentionTag } from "../core/ratelimit.js"
import {
  estadoPresentacion,
  avisoPresentacion,
  esAdminGrupo,
  mediaDeAutorSinPresentar,
  avisoMediaAjena
} from "../core/presentacion.js"

const MAX_AUDIO_SEG = 25
const MAX_VIDEO_SEG = 25
const MAX_VIDEO_TOLERANCE = 0.9 // acepta hasta 25.9 s en videos de ~25 s
const GUARDA_MS = 2 * 60 * 1000
const MAX_BYTES = 25 * 1024 * 1024
const MAX_STICKER_BYTES = 950 * 1000
const PTT = false

const TMP_DIR = path.join(process.cwd(), "tmp", "saudio")
try { fs.mkdirSync(TMP_DIR, { recursive: true }) } catch {}

const guardados = new Map()

const MAX_STICKERS = 4
const BLOQUEO_MS = 3 * 60 * 60 * 1000
const LIMITE_PATH = path.join(process.cwd(), "data", "limite_saudio.json")

function guardarLimites(db) {
  try {
    fs.mkdirSync(path.dirname(LIMITE_PATH), { recursive: true })
    fs.writeFileSync(LIMITE_PATH, JSON.stringify(db))
  } catch {}
}

function leerLimites() {
  let db = {}
  try { db = JSON.parse(fs.readFileSync(LIMITE_PATH, "utf8") || "{}") } catch {}
  const ahora = Date.now()
  let cambio = false
  for (const k of Object.keys(db)) {
    const e = db[k]
    if (!e || typeof e !== "object" || (e.hasta && e.hasta <= ahora)) { delete db[k]; cambio = true }
  }
  if (cambio) guardarLimites(db)
  return db
}

function sumarSticker(clave) {
  const db = leerLimites()
  const e = db[clave] || { n: 0, hasta: 0 }
  e.n += 1
  if (e.n >= MAX_STICKERS) {
    e.hasta = Date.now() + BLOQUEO_MS
    const t = setTimeout(leerLimites, BLOQUEO_MS + 1000)
    t.unref?.()
  }
  db[clave] = e
  guardarLimites(db)
  return e
}

const AVISO = (sock, msg, p, c, seg) =>
  `🚫 ${buildUserMentionTag(sock, msg)}\n\n` +
  `-┊ *ʟɪᴍɪᴛᴇ ᴀʟᴄᴀɴᴢᴀᴅᴏ:* ʜɪᴄɪꜱᴛᴇ ${MAX_STICKERS} ꜱᴛɪᴄᴋᴇʀꜱ ᴄᴏɴ ꜱᴏɴɪᴅᴏ\n` +
  `-┊ ɴᴇᴄᴇꜱɪᴛᴀꜱ ꜱᴏᴄɪᴀʟɪᴢᴀʀ ᴍᴀ́ꜱ, ɴᴏ ᴇꜱᴛᴀʀ ꜱᴏʟᴏ ʜᴀᴄɪᴇɴᴅᴏ ꜱᴛɪᴄᴋᴇʀꜱ 💬\n` +
  `-┊ ᴘᴏᴅʀᴀꜱ ᴠᴏʟᴠᴇʀ ᴀ ᴜꜱᴀʀ *${p}${c}* ᴇɴ *${tiempoLargo(seg)}*\n\n` +
  signature()

function tiempoLargo(seg) {
  const min = Math.max(1, Math.ceil(seg / 60))
  const h = Math.floor(min / 60)
  const m = min % 60
  return h > 0 ? `${h} ʜ ${m} ᴍɪɴ` : `${m} ᴍɪɴ`
}

const tmp = (ext) => path.join(TMP_DIR, `sa-${randomBytes(6).toString("hex")}.${ext}`)

function signature() {
  return `⟣ ©️ 𝓬𝓸𝓹𝔂𝓻𝓲𝓰𝓱𝓽|𝘑𝘊𝘒𝘡𝘐𝘯𝘧𝘪𝘯𝘪𝘵𝘺𝘓𝘰𝘰𝘱\n> ⟣ 𝗖𝗿𝗲𝗮𝘁𝗼𝗿𝘀 & 𝗗𝗲𝘃: 𝐽𝑜𝑠𝑒 𝐶 - 𝐾𝑎𝑡ℎ𝑦 𝑍`
}

function run(cmd, args, timeoutMs = 90000) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] })
    let err = ""
    const t = setTimeout(() => {
      try { p.kill("SIGKILL") } catch {}
      reject(new Error(`${cmd} tardó demasiado y se canceló`))
    }, timeoutMs)
    p.stderr.on("data", d => (err += d))
    p.on("error", e => { clearTimeout(t); reject(e) })
    p.on("close", code => {
      clearTimeout(t)
      code === 0
        ? resolve()
        : reject(Object.assign(
            new Error(err.split("\n").filter(Boolean).slice(-2).join(" ") || `${cmd} salió con código ${code}`),
            { detalle: err.split("\n").filter(Boolean).slice(-12).join("\n") }
          ))
    })
  })
}

async function conTemporal(buf, ext, fn) {
  const f = tmp(ext)
  fs.writeFileSync(f, buf)
  try { return await fn(f) } finally { try { fs.unlinkSync(f) } catch {} }
}

function info(buf, ext) {
  return conTemporal(buf, ext, (f) => new Promise((resolve) => {
    const p = spawn("ffmpeg", ["-hide_banner", "-i", f], { stdio: ["ignore", "ignore", "pipe"] })
    let err = ""
    p.stderr.on("data", d => (err += d))
    p.on("error", () => resolve({ dur: 0, tieneAudio: false, video: "" }))
    p.on("close", () => {
      const m = err.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/)
      const dur = m ? (+m[1]) * 3600 + (+m[2]) * 60 + parseFloat(m[3]) : 0
      const v = err.match(/Stream #[^\n]*Video:[^\n]*/)
      resolve({ dur, tieneAudio: /Stream #[^\n]*Audio:/.test(err), video: v ? v[0] : "" })
    })
  }))
}

function aNotaDeVoz(buf, ext) {
  return conTemporal(buf, ext, async (entrada) => {
    const salida = tmp("ogg")
    try {
      await run("ffmpeg", ["-y", "-v", "error", "-i", entrada, "-t", String(MAX_AUDIO_SEG), "-vn", "-map_metadata", "-1",
        "-ac", "1", "-ar", "48000", "-c:a", "libopus", "-b:a", "48k",
        "-vbr", "on", "-compression_level", "10", "-frame_duration", "20", "-avoid_negative_ts", "make_zero",
        "-f", "ogg", salida])
      return fs.readFileSync(salida)
    } finally { try { fs.unlinkSync(salida) } catch {} }
  })
}

function buildExif(metadata = {}) {
  const json = {
    "sticker-pack-id": "https://github.com/DikaArdnt/Hisoka-Morou",
    "sticker-pack-name": metadata.packname || "",
    "sticker-pack-publisher": metadata.author || "",
    "emojis": metadata.categories ? metadata.categories : [""]
  }
  const exifAttr = Buffer.from([
    0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00
  ])
  const jsonBuff = Buffer.from(JSON.stringify(json), "utf-8")
  const exif = Buffer.concat([exifAttr, jsonBuff])
  exif.writeUIntLE(jsonBuff.length, 14, 4)
  return exif
}

async function ponerExif(buf, metadata) {
  const fin = tmp("webp")
  const fout = tmp("webp")
  try {
    fs.writeFileSync(fin, buf)
    const img = new webp.Image()
    await img.load(fin)
    img.exif = buildExif(metadata)
    await img.save(fout)
    return fs.readFileSync(fout)
  } catch (e) {
    console.error("[saudio] no se pudo poner el exif:", e?.message || e)
    return buf
  } finally {
    try { fs.unlinkSync(fin) } catch {}
    try { fs.unlinkSync(fout) } catch {}
  }
}

function chunksWebp(buf) {
  const lista = []
  if (!formatoValido(buf, "webp")) return lista
  let i = 12
  while (i + 8 <= buf.length) {
    const id = buf.subarray(i, i + 4).toString("latin1")
    const len = buf.readUInt32LE(i + 4)
    if (i + 8 + len > buf.length) break
    lista.push({ id, datos: buf.subarray(i + 8, i + 8 + len) })
    i += 8 + len + (len & 1)
  }
  return lista
}

function limpiarManual(buf, metadata) {
  const cs = chunksWebp(buf)
  const vp8x = cs.find((c) => c.id === "VP8X")
  if (!vp8x || vp8x.datos.length < 10) throw new Error("webp sin cabecera extendida")
  const cabecera = Buffer.from(vp8x.datos)
  cabecera[0] = (cabecera[0] & 0x12) | 0x08
  const partes = [{ id: "VP8X", datos: cabecera }]
  for (const c of cs) if (["ANIM", "ANMF", "ALPH", "VP8 ", "VP8L"].includes(c.id)) partes.push(c)
  partes.push({ id: "EXIF", datos: buildExif(metadata) })
  const cuerpo = Buffer.concat(partes.map((c) => {
    const h = Buffer.alloc(8)
    h.write(c.id, 0, "latin1")
    h.writeUInt32LE(c.datos.length, 4)
    return Buffer.concat([h, c.datos, Buffer.alloc(c.datos.length & 1)])
  }))
  const riff = Buffer.alloc(12)
  riff.write("RIFF", 0, "latin1")
  riff.writeUInt32LE(4 + cuerpo.length, 4)
  riff.write("WEBP", 8, "latin1")
  return Buffer.concat([riff, cuerpo])
}

async function esAnimado(buf) {
  if (!formatoValido(buf, "webp")) return false
  if (chunksWebp(buf).some((c) => c.id === "ANMF" || c.id === "ANIM")) return true
  const f = tmp("webp")
  try {
    fs.writeFileSync(f, buf)
    const img = new webp.Image()
    await img.load(f)
    return !!img.hasAnim
  } catch {
    return false
  } finally { try { fs.unlinkSync(f) } catch {} }
}

async function limpiarAnimado(buf, metadata) {
  try {
    return await limpiarConMux(buf, metadata)
  } catch (e) {
    console.error("[saudio] webpmux no pudo, limpio a mano:", e?.message || e)
    return limpiarManual(buf, metadata)
  }
}

async function limpiarConMux(buf, metadata) {
  const fin = tmp("webp")
  const fout = tmp("webp")
  try {
    fs.writeFileSync(fin, buf)
    const img = new webp.Image()
    await img.load(fin)
    img.exif = buildExif(metadata)
    img.xmp = null
    img.iccp = null
    await img.save(fout)
    return fs.readFileSync(fout)
  } finally {
    try { fs.unlinkSync(fin) } catch {}
    try { fs.unlinkSync(fout) } catch {}
  }
}

const LIMITE_STICKER = MAX_STICKER_BYTES - 2000
const Q_BUENA = 38   // por debajo de esta calidad conviene achicar la resolución
const Q_MIN = 20
const Q_MAX = 80
const SUAVE_MS = 40 * 1000   // pasado este tiempo no se hacen más pruebas, solo se acorta
const DURO_MS = 100 * 1000   // tope absoluto: ffmpeg se cancela si se pasa

// menos cuadros en los largos = más fluido en el celular y menos peso
const fpsPara = (seg) => (seg <= 10 ? 15 : seg <= 20 ? 12 : 10)

async function convertir(buf, ext, seg, p, pre, vf, tmo) {
  const salida = tmp("webp")
  try {
    await conTemporal(buf, ext, (f) => run("ffmpeg", ["-y", "-v", "error", ...pre, "-i", f, "-t", String(seg), "-an", "-map_metadata", "-1",
      "-vf", vf,
      "-loop", "0", "-c:v", "libwebp", "-q:v", String(p.q), "-compression_level", "6", "-preset", "default", salida], tmo))
    return fs.readFileSync(salida)
  } finally { try { fs.unlinkSync(salida) } catch {} }
}

async function normalizarVideo(media, ext) {
  for (const bsf of ["h264_metadata", "hevc_metadata"]) {
    const salida = tmp("mp4")
    try {
      await conTemporal(media, ext, (f) => run("ffmpeg", ["-y", "-v", "error", "-i", f, "-an", "-c:v", "copy",
        "-bsf:v", `${bsf}=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1`, salida]))
      return fs.readFileSync(salida)
    } catch {
    } finally { try { fs.unlinkSync(salida) } catch {} }
  }
  return null
}

const ganadoras = new WeakMap()

const vfsDe = (p) => {
  const base = `scale=${p.size}:${p.size}:force_original_aspect_ratio=increase,crop=${p.size}:${p.size}`
  return { vf1: `fps=${p.fps},${base}`, vf2: `${base},format=yuva420p` }
}

async function aWebp(media, ext, seg, p, tmo) {
  const g = ganadoras.get(media)
  if (g) return await convertir(g.fuente, g.ext, seg, p, g.pre, vfsDe(p)[g.vf], tmo)

  const intentos = [[[], "vf1"], [["-reinit_filter", "0"], "vf1"], [["-reinit_filter", "0"], "vf2"]]
  let ultimo = null
  for (const [pre, vf] of intentos) {
    try {
      const out = await convertir(media, ext, seg, p, pre, vfsDe(p)[vf], tmo)
      ganadoras.set(media, { fuente: media, ext, pre, vf })
      return out
    } catch (e) { ultimo = e }
  }

  const limpio = ext === "mp4" || ext === "bin" ? await normalizarVideo(media, ext) : null
  if (limpio) {
    const pre = ["-reinit_filter", "0"]
    try {
      const out = await convertir(limpio, "mp4", seg, p, pre, vfsDe(p).vf1, tmo)
      ganadoras.set(media, { fuente: limpio, ext: "mp4", pre, vf: "vf1" })
      return out
    } catch (e) { ultimo = e }
  }
  throw ultimo
}

// Mide cuánto pesa por segundo a dos calidades y deduce la calidad exacta que llena el límite
async function modelarCalidad(media, ext, prueba, fps, size, objetivo, resta) {
  const medir = async (q) => (await aWebp(media, ext, prueba, { fps, q, size }, resta())).length / prueba
  const alto = await medir(50)
  const bajo = await medir(30)
  const pend = (Math.log(alto) - Math.log(bajo)) / 20
  if (!(pend > 0.005)) {
    // el peso casi no cambia con la calidad (imagen quieta): no hay nada que afinar
    return { size, q: alto <= objetivo ? 70 : Q_MIN, pend: 0, bps: (q) => alto }
  }
  const q = Math.max(Q_MIN, Math.min(Q_MAX, Math.round(50 + (Math.log(objetivo) - Math.log(alto)) / pend)))
  console.log(`[saudio] ${size}px ${fps}fps: ${(alto / 1024).toFixed(0)} KB/s @q50, ${(bajo / 1024).toFixed(0)} KB/s @q30 -> q${q}`)
  return { size, q, pend, bps: (qq) => alto * Math.exp(pend * (qq - 50)) }
}

async function crearSticker(media, ext, seg) {
  const t0 = Date.now()
  const resta = () => Math.max(15000, DURO_MS - (Date.now() - t0))
  const deseado = Math.min(seg, MAX_AUDIO_SEG)
  const fps = fpsPara(deseado)
  const prueba = Math.min(deseado, 5)
  const objetivo = (LIMITE_STICKER * 0.93) / deseado // bytes por segundo que podemos gastar

  // 1) la mayor resolución que mantenga buena calidad
  let el = null
  for (const size of [512, 448, 384]) {
    el = await modelarCalidad(media, ext, prueba, fps, size, objetivo, resta)
    if (el.q >= Q_BUENA || Date.now() - t0 > SUAVE_MS) break
  }

  // 2) si ni así cabe todo, se acorta el sticker (el audio sigue completo)
  let q = el.q
  let dur = deseado
  const bpsElegido = el.bps(q)
  if (bpsElegido * deseado > LIMITE_STICKER * 0.93) {
    dur = Math.max(2, Math.min(deseado, Math.floor((LIMITE_STICKER * 0.93) / bpsElegido)))
  }

  // 3) se crea; si se pasa del límite se baja la calidad (o se acorta si ya no hay tiempo)
  for (let i = 0; i < 4; i++) {
    const b = await aWebp(media, ext, dur, { fps, q, size: el.size }, resta())
    console.log(`[saudio] sticker ${dur}s (audio ${seg}s) | ${el.size}px ${fps}fps q${q} | ${(b.length / 1024).toFixed(0)} KB | ${((Date.now() - t0) / 1000).toFixed(1)}s`)
    if (b.length <= LIMITE_STICKER) return b
    const bajar = el.pend ? Math.ceil(Math.log(b.length / (LIMITE_STICKER * 0.96)) / el.pend) : 5
    if (q - bajar >= Q_MIN && Date.now() - t0 < SUAVE_MS) q -= Math.max(bajar, 2)
    else dur = Math.max(2, Math.floor(dur * 0.9 * LIMITE_STICKER / b.length))
  }
  throw new Error("No pude reducir el sticker a menos de 1 MB. Usa un video más corto.")
}

function formatoValido(buf, tipo) {
  if (!buf || buf.length < 12) return false
  if (tipo === "ogg") return buf.subarray(0, 4).toString("latin1") === "OggS"
  return buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP"
}

function webpLimpio(buf) {
  if (!formatoValido(buf, "webp")) return false
  const permitidos = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF", "EXIF"])
  const claves = ["sticker-pack-id", "sticker-pack-name", "sticker-pack-publisher", "emojis"]
  let i = 12
  while (i + 8 <= buf.length) {
    const id = buf.subarray(i, i + 4).toString("latin1")
    const len = buf.readUInt32LE(i + 4)
    if (!permitidos.has(id)) return false
    if (id === "EXIF") {
      try {
        const j = JSON.parse(buf.subarray(i + 8 + 22, i + 8 + len).toString("utf8"))
        if (Object.keys(j).some(k => !claves.includes(k))) return false
      } catch { return false }
    }
    i += 8 + len + (len & 1)
  }
  return true
}

function oggLimpio(buf) {
  if (!formatoValido(buf, "ogg")) return false
  const i = buf.indexOf("OpusTags")
  if (i < 0) return false
  try {
    let p = i + 8
    p += 4 + buf.readUInt32LE(p)
    const n = buf.readUInt32LE(p)
    p += 4
    for (let k = 0; k < n; k++) {
      const l = buf.readUInt32LE(p)
      p += 4
      if (!/^encoder=/i.test(buf.subarray(p, p + l).toString("utf8"))) return false
      p += l
    }
    return true
  } catch { return false }
}

const extDe = (mime = "") => {
  if (mime.includes("webp")) return "webp"
  if (mime.includes("png")) return "png"
  if (mime.includes("jpeg") || mime.includes("jpg")) return "jpg"
  if (mime.includes("gif")) return "gif"
  if (mime.includes("mp4") || mime.startsWith("video/")) return "mp4"
  if (mime.includes("ogg") || mime.includes("opus")) return "ogg"
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3"
  if (mime.includes("m4a") || mime.includes("aac") || mime.includes("mp4a")) return "m4a"
  if (mime.startsWith("audio/")) return "ogg"
  return "bin"
}

function getCtx(msg) {
  const m = msg?.message || {}
  return (
    m.extendedTextMessage?.contextInfo ||
    m.imageMessage?.contextInfo ||
    m.videoMessage?.contextInfo ||
    m.audioMessage?.contextInfo ||
    null
  )
}

function pickTarget(msg) {
  const ctx = getCtx(msg)
  const src = ctx?.quotedMessage || msg?.message || {}
  const respondio = !!ctx?.stanzaId
  if (src.audioMessage) return { tipo: "audio", node: src.audioMessage, respondio }
  if (src.videoMessage) return { tipo: "video", node: src.videoMessage, respondio }
  if (src.imageMessage) return { tipo: "image", node: src.imageMessage, respondio }
  if (src.stickerMessage) return { tipo: "sticker", node: src.stickerMessage, respondio }
  return { tipo: null, node: null, respondio }
}

async function descargar(node, tipo) {
  const stream = await downloadContentFromMessage(node, tipo)
  const chunks = []
  for await (const c of stream) chunks.push(c)
  return Buffer.concat(chunks)
}

const AYUDA = (p, c) =>
`-┊ *Sticker con sonido* 🔊

Convierte un video en un sticker que suena al tocarlo.

*Con un video que ya tiene sonido:*
- Respóndele con *${p}${c}*
- O envíalo con *${p}${c}* en el pie de foto

*Con una imagen, sticker o video sin sonido:*
1️⃣ Responde a un audio o nota de voz con *${p}${c}* (se guarda 2 minutos)
2️⃣ Después responde a la imagen, sticker o video con *${p}${c}*

⏱ Duración máxima: ${MAX_AUDIO_SEG} segundos

${signature()}`

async function enviarNativo(sock, chatId, stickerBuf, oggBuf, segundos) {
  const subida = { upload: sock.waUploadToServer }
  const st = await prepareWAMessageMedia({ sticker: stickerBuf }, subida)
  const au = await prepareWAMessageMedia(
    { audio: oggBuf, mimetype: "audio/ogg; codecs=opus", ptt: PTT, seconds: segundos },
    subida
  )
  const stickerMsg = st?.stickerMessage
  const audioMsg = au?.audioMessage
  if (!stickerMsg || !audioMsg) throw new Error("No se pudo subir el sticker o el audio.")

  audioMsg.mimetype = "audio/ogg; codecs=opus"
  audioMsg.seconds = segundos
  audioMsg.ptt = PTT

  // Objeto normal de Baileys: así pone mediatype="sticker" y codifica el campo 134 solo
  const mensaje = {
    audioStickerMessage: {
      message: {
        stickerMessage: { ...stickerMsg, audioMessage: audioMsg }
      }
    }
  }
  await sock.relayMessage(chatId, mensaje, { messageId: generateMessageIDV2(sock.user?.id) })
}

async function enviarSeparado(sock, chatId, msg, stickerBuf, oggBuf) {
  const enviado = await sock.sendMessage(chatId, { sticker: stickerBuf }, { quoted: msg })
  await sock.sendMessage(
    chatId,
    { audio: oggBuf, mimetype: "audio/ogg; codecs=opus", ptt: true },
    { quoted: enviado || msg }
  )
}

async function reaccion(sock, msg, emoji) {
  try { await sock.sendMessage(msg.key.remoteJid, { react: { text: emoji, key: msg.key } }) } catch {}
}

export default async function saudio(sock, msg, { command = "saudio", usedPrefix = ".", senderNum, isOwner } = {}) {
  const chatId = msg?.key?.remoteJid
  if (!chatId) return

  if (!isOwner) {
    const estadoPres = estadoPresentacion(sock, msg, senderNum)
    if (estadoPres !== "aprobado" && !(await esAdminGrupo(sock, msg, senderNum))) {
      await reaccion(sock, msg, "🚫")
      return sock.sendMessage(chatId, {
        text: avisoPresentacion(sock, msg, estadoPres, `${usedPrefix}${command}`),
        mentions: [buildUserMentionJid(sock, msg)]
      }, { quoted: msg })
    }
  }

  const modoAlterno = /^(saudio2|saudiob)$/i.test(command)
  const responder = (text) => sock.sendMessage(chatId, { text }, { quoted: msg })

  const { tipo, node, respondio } = pickTarget(msg)

  if (!tipo) {
    if (respondio) {
      return responder(
        `*⚠️ No pude leer el mensaje al que respondiste.*\n> Puede que haya sido eliminado, que sea muy antiguo o que el bot no lo recibió. Reenvía el video o imagen y respóndele a ese mensaje nuevo con *${usedPrefix}${command}*.`
      )
    }
    return responder(AYUDA(usedPrefix, command))
  }

  if (!isOwner && respondio && tipo !== "audio") {
    const autorJid = getCtx(msg)?.participant
    if (await mediaDeAutorSinPresentar(sock, msg, senderNum, autorJid)) {
      await reaccion(sock, msg, "🚫")
      return sock.sendMessage(chatId, avisoMediaAjena(sock, msg, autorJid), { quoted: msg })
    }
  }

  const clave = String(senderNum || msg?.key?.participant || chatId)
  for (const [k, v] of guardados) if (Date.now() - v.t > GUARDA_MS) guardados.delete(k)

  const mime = node?.mimetype || ""

  try {
    if (tipo === "audio") {
      await reaccion(sock, msg, "⏳")
      const buf = await descargar(node, "audio")
      if (!buf?.length) throw new Error("No pude descargar el audio.")
      if (buf.length > MAX_BYTES) throw new Error("El audio es demasiado pesado.")
      const ogg = await aNotaDeVoz(buf, extDe(mime))
      guardados.set(clave, { buf: ogg, t: Date.now() })
      await reaccion(sock, msg, "✅")
      return responder(
        `*✅ Audio guardado* (recortado a ${MAX_AUDIO_SEG} s máx.).\n> Ahora responde a la imagen, video o sticker con *${usedPrefix}${command}*. Vence en 2 minutos.`
      )
    }

    const ahora = Date.now()

    const lim = leerLimites()[clave]
    if (!isOwner && lim && lim.n >= MAX_STICKERS && lim.hasta > ahora) {
      await reaccion(sock, msg, "🚫")
      return sock.sendMessage(chatId, {
        text: AVISO(sock, msg, usedPrefix, command, Math.ceil((lim.hasta - ahora) / 1000)),
        mentions: [buildUserMentionJid(sock, msg)]
      }, { quoted: msg })
    }

    await reaccion(sock, msg, "⏳")
    const media = await descargar(node, tipo)
    if (!media?.length) throw new Error("No pude descargar el archivo.")
    if (media.length > MAX_BYTES) throw new Error("El archivo es demasiado pesado.")

    const ext = extDe(mime)
    const esVideo = tipo === "video"
    let audio = null

    if (esVideo) {
      const inf = await info(media, ext)
      const limiteReal = MAX_VIDEO_SEG + MAX_VIDEO_TOLERANCE
      console.log(`[saudio] video original ${inf.dur.toFixed(1)}s (límite ${limiteReal.toFixed(1)}s) | audio: ${inf.tieneAudio ? "si" : "no"}`)
      console.log(`[saudio] ${inf.video}`)
      if (inf.dur > limiteReal) {
        throw new Error(`El video dura ${inf.dur.toFixed(1)} s. Usa uno de ${MAX_VIDEO_SEG} s o menos.`)
      }
      if (inf.tieneAudio) audio = await aNotaDeVoz(media, ext)
    }

    if (!audio) {
      const g = guardados.get(clave)
      if (g && Date.now() - g.t <= GUARDA_MS) audio = g.buf
    }
    if (!audio) {
      await reaccion(sock, msg, "❌")
      return responder(
        `*⚠️ No tengo ningún audio para ese sticker.*\n> Esto no tiene sonido. Primero responde a un audio con *${usedPrefix}${command}* y luego repite este paso.`
      )
    }

    const dur = (await info(audio, "ogg").catch(() => ({ dur: 0 }))).dur
    const segundos = Math.max(1, Math.min(MAX_AUDIO_SEG, Math.round(dur) || 1))

    const senderName = msg?.pushName || "Usuario Desconocido"
    const metaPack = {
      packname: `⟢ ${senderName} `,
      author: `𝘑𝘊𝘒𝘡𝘐𝘯𝘧𝘪𝘯𝘪𝘵𝘺𝘓𝘰𝘰𝘱 - 「 𝐽𝑜𝑠𝑒 𝐶 | 𝐾𝑎𝑡ℎ𝑦 𝑍 」`
    }

    let stk
    const animado = await esAnimado(media)
    if (tipo === "sticker" || animado) {
      if (media.length > MAX_STICKER_BYTES) {
        throw new Error("El sticker pesa más de 1 MB y WhatsApp no lo acepta con sonido.")
      }
      if (animado) {
        stk = await limpiarAnimado(media, metaPack)
      } else {
        stk = await ponerExif(await crearSticker(media, ext, segundos), metaPack)
      }
      if (stk.length > MAX_STICKER_BYTES) {
        throw new Error("El sticker pesa más de 1 MB y WhatsApp no lo acepta con sonido.")
      }
    } else {
      const base = await crearSticker(media, ext, segundos)
      stk = await ponerExif(base, metaPack)
    }

    if (!oggLimpio(audio)) audio = await aNotaDeVoz(audio, "ogg")
    if (!webpLimpio(stk)) stk = await limpiarAnimado(stk, metaPack)

    if (!oggLimpio(audio) || !webpLimpio(stk)) {
      throw new Error("No pude limpiar el archivo por completo, no se envió.")
    }

    console.log(`[saudio] audio ${dur.toFixed(1)}s (usado ${segundos}s) | sticker final ${(stk.length / 1024).toFixed(0)} KB | modo ${modoAlterno ? "alterno" : "nativo"}`)

    if (modoAlterno) {
      await enviarSeparado(sock, chatId, msg, stk, audio)
    } else {
      try {
        await enviarNativo(sock, chatId, stk, audio, segundos)
        console.log("[saudio] enviado nativo OK")
      } catch (e) {
        console.error("[saudio] el envío nativo falló, uso el modo alterno:", e)
        await enviarSeparado(sock, chatId, msg, stk, audio)
      }
    }

    guardados.delete(clave)

    if (!isOwner) sumarSticker(clave)

    await reaccion(sock, msg, "✅")
  } catch (e) {
    console.error("[saudio]", e, e?.detalle || "")
    await reaccion(sock, msg, "❌")
    const crudo = String(e?.message || "")
    const amable = /ffmpeg|libwebp|vost|vist|Nothing was written|Invalid argument|Decode error|Error while/i.test(crudo)
      ? "No pude convertir ese archivo. Prueba con otro video, imagen o sticker."
      : crudo || "Error desconocido"
    await responder(`*❌ No pude hacerlo.*\n> ${amable}`)
  }
}