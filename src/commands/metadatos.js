import fs from "fs"
import path from "path"
import { spawn } from "child_process"
import { randomBytes } from "crypto"
import { downloadContentFromMessage } from "baileys"

const MAX_BYTES = 25 * 1024 * 1024
const MAX_FILAS = 14
const TMP_DIR = path.join(process.cwd(), "tmp", "metadatos")
try { fs.mkdirSync(TMP_DIR, { recursive: true }) } catch {}

const tmp = (ext) => path.join(TMP_DIR, `md-${randomBytes(6).toString("hex")}.${ext}`)

const signature = () =>
  `⟣ ©️ 𝓬𝓸𝓹𝔂𝓻𝓲𝓰𝓱𝓽|𝘑𝘊𝘒𝘡𝘐𝘯𝘧𝘪𝘯𝘪𝘵𝘺𝘓𝘰𝘰𝘱\n> ⟣ 𝗖𝗿𝗲𝗮𝘁𝗼𝗿𝘀 & 𝗗𝗲𝘃: 𝐽𝑜𝑠𝑒 𝐶 - 𝐾𝑎𝑡ℎ𝑦 𝑍`

const RE_UBICACION = /gps|location|latitude|longitude|iso6709|geo/i
const TECNICOS = new Set(["encoder", "handler_name", "vendor_id", "language", "major_brand", "minor_version", "compatible_brands"])

const corto = (v, n = 70) => String(v).replace(/\s+/g, " ").trim().slice(0, n)

const TAM = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 }
const NOMBRES_EXIF = {
  0x010f: "Make", 0x0110: "Model", 0x0131: "Software", 0x0132: "DateTime",
  0x013b: "Artist", 0x8298: "Copyright", 0x010e: "ImageDescription"
}

function leerTiff(t, items) {
  try {
    if (t.length < 8) return
    const orden = t.toString("latin1", 0, 2)
    const le = orden === "II"
    if (!le && orden !== "MM") return
    const u16 = (o) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o))
    const u32 = (o) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o))

    const entradas = (off) => {
      const n = Math.min(u16(off), 300)
      const r = []
      for (let k = 0; k < n; k++) {
        const o = off + 2 + k * 12
        const tag = u16(o)
        const tipo = u16(o + 2)
        const cnt = u32(o + 4)
        const bytes = (TAM[tipo] || 1) * cnt
        r.push({ tag, tipo, cnt, pos: bytes <= 4 ? o + 8 : u32(o + 8) })
      }
      return r
    }
    const texto = (e) => t.toString("latin1", e.pos, e.pos + e.cnt).replace(/\0[\s\S]*$/, "").trim()
    const racional = (e) => {
      const v = []
      for (let k = 0; k < e.cnt; k++) {
        const a = u32(e.pos + k * 8)
        const b = u32(e.pos + k * 8 + 4)
        v.push(b ? a / b : 0)
      }
      return v
    }
    const grados = (v) => (v[0] || 0) + (v[1] || 0) / 60 + (v[2] || 0) / 3600

    for (const e of entradas(u32(4))) {
      if (NOMBRES_EXIF[e.tag] && e.tipo === 2) items.push([`EXIF.${NOMBRES_EXIF[e.tag]}`, corto(texto(e)), "dato"])
      if (e.tag === 0x8769) {
        for (const x of entradas(u32(e.pos))) {
          if (x.tag === 0x9003 && x.tipo === 2) items.push(["EXIF.DateTimeOriginal", corto(texto(x)), "dato"])
        }
      }
      if (e.tag === 0x8825) {
        const g = {}
        for (const x of entradas(u32(e.pos))) g[x.tag] = x
        if (g[2] && g[4]) {
          const lat = grados(racional(g[2])).toFixed(5)
          const lon = grados(racional(g[4])).toFixed(5)
          items.push(["GPS", `${lat} ${g[1] ? texto(g[1]) : ""}, ${lon} ${g[3] ? texto(g[3]) : ""}`.trim(), "ubicacion"])
        } else {
          items.push(["GPS", "presente", "ubicacion"])
        }
      }
    }
  } catch {}
}

function leerWebp(buf) {
  const items = []
  const conteo = {}
  let i = 12
  while (i + 8 <= buf.length) {
    const id = buf.subarray(i, i + 4).toString("latin1")
    const len = buf.readUInt32LE(i + 4)
    conteo[id] = (conteo[id] || 0) + 1
    const dato = buf.subarray(i + 8, i + 8 + len)
    if (id === "EXIF") {
      const ini = dato.indexOf(0x7b)
      if (ini >= 0) {
        try {
          const j = JSON.parse(dato.subarray(ini).toString("utf8"))
          for (const [k, v] of Object.entries(j)) items.push([`pack.${k}`, corto(typeof v === "string" ? v : JSON.stringify(v)), "pack"])
        } catch {}
      }
      leerTiff(dato.subarray(dato.toString("latin1", 0, 6) === "Exif\0\0" ? 6 : 0), items)
    }
    if (id === "XMP ") items.push(["XMP", corto(dato.toString("utf8"), 90), "dato"])
    if (id === "ICCP") items.push(["ICC", "perfil de color", "dato"])
    i += 8 + len + (len & 1)
  }
  const estructura = Object.entries(conteo).map(([k, v]) => (v > 1 ? `${k.trim()}×${v}` : k.trim())).join(", ")
  const animado = !!conteo.ANIM
  return { tipo: animado ? "sticker/webp animado" : "sticker/webp", estructura, items }
}

function leerJpeg(buf) {
  const items = []
  let i = 2
  while (i + 4 <= buf.length && buf[i] === 0xff) {
    const m = buf[i + 1]
    if (m === 0xda || m === 0xd9) break
    const len = buf.readUInt16BE(i + 2)
    const seg = buf.subarray(i + 4, i + 2 + len)
    if (m === 0xe1) {
      if (seg.toString("latin1", 0, 6) === "Exif\0\0") leerTiff(seg.subarray(6), items)
      else if (seg.toString("latin1", 0, 28).startsWith("http://ns.adobe.com/xap/1.0/")) items.push(["XMP", "presente", "dato"])
    }
    if (m === 0xfe) items.push(["Comentario", corto(seg.toString("utf8")), "dato"])
    if (m === 0xed) items.push(["IPTC/Photoshop", "presente", "dato"])
    i += 2 + len
  }
  return { tipo: "imagen/jpeg", estructura: "", items }
}

function leerPng(buf) {
  const items = []
  let i = 8
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i)
    const tipo = buf.toString("latin1", i + 4, i + 8)
    const d = buf.subarray(i + 8, i + 8 + len)
    if (tipo === "tEXt" || tipo === "iTXt" || tipo === "zTXt") {
      const z = d.indexOf(0)
      const k = d.toString("latin1", 0, z >= 0 ? z : Math.min(40, d.length))
      items.push([`PNG.${k}`, tipo === "tEXt" ? corto(d.subarray(k.length + 1).toString("latin1")) : "(texto)", "dato"])
    }
    if (tipo === "eXIf") leerTiff(d, items)
    if (tipo === "tIME") items.push(["PNG.tIME", "presente", "dato"])
    i += 12 + len
    if (tipo === "IEND") break
  }
  return { tipo: "imagen/png", estructura: "", items }
}

function ffprobe(file) {
  return new Promise((resolve) => {
    const p = spawn("ffprobe", ["-v", "error", "-show_format", "-show_streams", "-of", "json", file], { stdio: ["ignore", "pipe", "pipe"] })
    let out = ""
    p.stdout.on("data", (d) => (out += d))
    p.on("error", () => resolve(null))
    p.on("close", () => {
      try { resolve(JSON.parse(out)) } catch { resolve(null) }
    })
  })
}

const claseTag = (k) => (TECNICOS.has(k.toLowerCase()) ? "tecnico" : "dato")

async function leerMedia(buf) {
  const f = tmp("bin")
  try {
    fs.writeFileSync(f, buf)
    const j = await ffprobe(f)
    if (!j) return { tipo: "audio/video", estructura: "ffprobe no disponible", items: [], ilegible: true }
    const items = []
    const fm = j.format || {}
    for (const [k, v] of Object.entries(fm.tags || {})) items.push([k, corto(v), claseTag(k)])
    ;(j.streams || []).forEach((s, n) => {
      for (const [k, v] of Object.entries(s.tags || {})) items.push([`stream${n}.${k}`, corto(v), claseTag(k)])
    })
    const tiene = (t) => (j.streams || []).some((s) => s.codec_type === t)
    const codecs = (j.streams || []).map((s) => `${s.codec_type}:${s.codec_name}`).join(", ")
    const dur = fm.duration ? `${Number(fm.duration).toFixed(1)} s` : ""
    const tipo = tiene("video") ? "video" : tiene("audio") ? "audio" : "archivo"
    return { tipo, estructura: [fm.format_name, codecs, dur].filter(Boolean).join(" · "), items }
  } finally { try { fs.unlinkSync(f) } catch {} }
}

export async function analizar(buf) {
  let r
  if (buf.length >= 12 && buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") r = leerWebp(buf)
  else if (buf[0] === 0xff && buf[1] === 0xd8) r = leerJpeg(buf)
  else if (buf.length > 8 && buf.toString("latin1", 1, 4) === "PNG") r = leerPng(buf)
  else r = await leerMedia(buf)
  for (const it of r.items) if (it[2] === "dato" && RE_UBICACION.test(it[0])) it[2] = "ubicacion"
  return r
}

export function armar(r, bytes) {
  const ubic = r.items.filter((x) => x[2] === "ubicacion")
  const datos = r.items.filter((x) => x[2] === "dato")
  let estado = "✅ *limpio* (solo trae datos propios del archivo)"
  if (r.ilegible) estado = "❔ *no pude leerlo*"
  else if (ubic.length) estado = "🚨 *trae UBICACIÓN*"
  else if (datos.length) estado = `⚠️ *trae ${datos.length} dato(s) extra*`

  const marca = { ubicacion: "📍", dato: "•", pack: "·", tecnico: "·" }
  const orden = { ubicacion: 0, dato: 1, pack: 2, tecnico: 3 }
  const filas = [...r.items].sort((a, b) => orden[a[2]] - orden[b[2]])
  const mostradas = filas.slice(0, MAX_FILAS).map(([k, v, c]) => `-┊ ${marca[c]} *${k}:* ${v}`)
  if (filas.length > MAX_FILAS) mostradas.push(`-┊ … y ${filas.length - MAX_FILAS} más`)

  return (
    `🔎 *ᴍᴇᴛᴀᴅᴀᴛᴏꜱ* · ${r.tipo} · ${(bytes / 1024).toFixed(0)} KB\n\n` +
    `-┊ *Estado:* ${estado}\n` +
    (r.estructura ? `-┊ *Estructura:* ${r.estructura}\n` : "") +
    (mostradas.length ? mostradas.join("\n") + "\n" : `-┊ _(sin metadatos)_\n`) +
    `\n${signature()}`
  )
}

function elegir(msg) {
  const m = msg?.message || {}
  const ctx =
    m.extendedTextMessage?.contextInfo ||
    m.imageMessage?.contextInfo ||
    m.videoMessage?.contextInfo ||
    m.audioMessage?.contextInfo ||
    m.documentMessage?.contextInfo ||
    null
  const src = ctx?.quotedMessage || m
  const doc = src.documentMessage || src.documentWithCaptionMessage?.message?.documentMessage
  if (src.stickerMessage) return { tipo: "sticker", node: src.stickerMessage }
  if (src.imageMessage) return { tipo: "image", node: src.imageMessage }
  if (src.videoMessage) return { tipo: "video", node: src.videoMessage }
  if (src.audioMessage) return { tipo: "audio", node: src.audioMessage }
  if (doc) return { tipo: "document", node: doc }
  return { tipo: null, node: null }
}

async function descargar(node, tipo) {
  const stream = await downloadContentFromMessage(node, tipo)
  const chunks = []
  for await (const c of stream) chunks.push(c)
  return Buffer.concat(chunks)
}

export default async function metadatos(sock, msg, { isOwner = false, usedPrefix = ".", command = "metadatos" } = {}) {
  const chatId = msg?.key?.remoteJid
  if (!chatId) return
  if (!isOwner && !msg.key?.fromMe) return

  const responder = (text) => sock.sendMessage(chatId, { text }, { quoted: msg })
  const { tipo, node } = elegir(msg)

  if (!tipo) {
    return responder(
      `-┊ *Metadatos* 🔎\n\nResponde a una imagen, audio, video, sticker o documento con *${usedPrefix}${command}* y te digo qué datos ocultos trae.\n\n${signature()}`
    )
  }

  try {
    await sock.sendMessage(chatId, { react: { text: "🔎", key: msg.key } }).catch(() => {})
    const buf = await descargar(node, tipo)
    if (!buf?.length) throw new Error("No pude descargar el archivo.")
    if (buf.length > MAX_BYTES) throw new Error("El archivo es demasiado pesado.")
    const r = await analizar(buf)
    await responder(armar(r, buf.length))
  } catch (e) {
    console.error("[metadatos]", e)
    await responder(`*❌ No pude leer el archivo.*\n> ${e?.message || "Error desconocido"}`)
  }
}
