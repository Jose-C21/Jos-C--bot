import { proto } from "baileys"

const DIV = "┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄"
const HIDDEN = new Set([
  "url", "directPath", "fileSha256", "fileEncSha256", "mediaKey", "waveform",
  "firstFrameSidecar", "pngThumbnail", "jpegThumbnail", "streamingSidecar", "e2EeMediaKey"
])

const RAW_KEEP = 40
const RAW_MAX_BYTES = 800_000
const RAW_TTL_MS = 10 * 60 * 1000
const rawRing = []
let hooked = false

const SCHEMA = {
  root: {
    names: {
      1: "conversation", 3: "imageMessage", 6: "extendedTextMessage", 7: "documentMessage",
      8: "audioMessage", 9: "videoMessage", 12: "protocolMessage", 26: "stickerMessage",
      31: "deviceSentMessage", 35: "messageContextInfo", 37: "viewOnceMessage",
      40: "ephemeralMessage", 55: "viewOnceMessageV2", 134: "audioStickerMessage"
    },
    child: { 6: "ext", 8: "audio", 26: "sticker", 31: "devsent", 35: "mctx", 37: "wrap", 40: "wrap", 55: "wrap", 134: "wrap" }
  },
  wrap: { names: { 1: "message" }, child: { 1: "root" } },
  devsent: { names: { 1: "destinationJid", 2: "message" }, child: { 2: "root" } },
  mctx: { names: {}, child: {} },
  ext: { names: { 1: "text", 2: "matchedText", 16: "jpegThumbnail", 17: "contextInfo" }, child: { 17: "ctx" } },
  ctx: { names: { 1: "stanzaId", 2: "participant", 3: "quotedMessage", 4: "remoteJid", 15: "mentionedJid" }, child: { 3: "root" } },
  sticker: {
    names: {
      1: "url", 2: "fileSha256", 3: "fileEncSha256", 4: "mediaKey", 5: "mimetype", 6: "height",
      7: "width", 8: "directPath", 9: "fileLength", 10: "mediaKeyTimestamp", 11: "firstFrameLength",
      12: "firstFrameSidecar", 13: "isAnimated", 16: "pngThumbnail", 17: "contextInfo",
      18: "stickerSentTs", 19: "isAvatar", 20: "isAiSticker", 21: "isLottie", 22: "accessibilityLabel"
    },
    child: { 17: "ctx" }
  },
  audio: {
    names: {
      1: "url", 2: "mimetype", 3: "fileSha256", 4: "fileLength", 5: "seconds", 6: "ptt",
      7: "mediaKey", 8: "fileEncSha256", 9: "directPath", 10: "mediaKeyTimestamp",
      17: "contextInfo", 19: "streamingSidecar", 20: "waveform", 21: "backgroundArgb"
    },
    child: { 17: "ctx" }
  },
  "?": { names: {}, child: {} }
}

function readVarint(buf, pos) {
  let result = 0n
  let shift = 0n
  while (pos < buf.length) {
    const b = buf[pos++]
    result |= BigInt(b & 0x7f) << shift
    if (!(b & 0x80)) return { value: result, pos }
    shift += 7n
    if (shift > 70n) return null
  }
  return null
}

function parseFields(buf) {
  const fields = []
  let pos = 0
  while (pos < buf.length) {
    const tag = readVarint(buf, pos)
    if (!tag) return null
    pos = tag.pos
    const n = Number(tag.value >> 3n)
    const wt = Number(tag.value & 7n)
    if (n < 1 || n > 5000) return null
    if (wt === 0) {
      const v = readVarint(buf, pos)
      if (!v) return null
      pos = v.pos
      fields.push({ n, wt, value: v.value })
    } else if (wt === 1 || wt === 5) {
      const size = wt === 1 ? 8 : 4
      if (pos + size > buf.length) return null
      fields.push({ n, wt, bytes: buf.subarray(pos, pos + size) })
      pos += size
    } else if (wt === 2) {
      const l = readVarint(buf, pos)
      if (!l) return null
      pos = l.pos
      const len = Number(l.value)
      if (len < 0 || pos + len > buf.length) return null
      fields.push({ n, wt, bytes: buf.subarray(pos, pos + len) })
      pos += len
    } else {
      return null
    }
  }
  return fields
}

const isAscii = (b) => b.length > 0 && b.every((x) => x >= 32 && x <= 126)
const hex = (b, max = 12) => Buffer.from(b.subarray(0, max)).toString("hex") + (b.length > max ? "…" : "")

function walkRaw(buf, ctx, depth, lines, found) {
  const fields = parseFields(buf)
  if (!fields) return false
  const schema = SCHEMA[ctx] || SCHEMA["?"]
  const pad = "  ".repeat(depth)

  for (const f of fields) {
    const name = schema.names[f.n] || "?"
    const label = `#${f.n} ${name}`

    if (ctx === "ctx" && f.n === 3 && f.wt === 2) found.quoted.push(f.bytes)
    if (ctx === "sticker" && name === "?") found.extras.push({ n: f.n, wt: f.wt, size: f.bytes ? f.bytes.length : null })
    if (f.n === 134 && f.wt === 2) found.extras.push({ n: 134, wt: 2, size: f.bytes.length, top: true })

    if (f.wt === 0) {
      lines.push(`${pad}${label} = ${f.value}`)
      continue
    }
    if (f.wt === 1 || f.wt === 5) {
      lines.push(`${pad}${label} = ${hex(f.bytes, 8)}`)
      continue
    }
    if (isAscii(f.bytes)) {
      const t = Buffer.from(f.bytes).toString("utf8")
      lines.push(`${pad}${label} = "${t.length > 80 ? t.slice(0, 80) + "…" : t}"`)
      continue
    }
    const childCtx = schema.child[f.n]
    if (depth < 10 && f.bytes.length > 0 && (childCtx || name === "?")) {
      const idx = lines.length
      lines.push(`${pad}${label} {`)
      if (walkRaw(f.bytes, childCtx || "?", depth + 1, lines, found)) {
        lines.push(`${pad}}`)
        continue
      }
      lines.length = idx
    }
    lines.push(`${pad}${label} <bytes ${f.bytes.length}> ${hex(f.bytes)}`)
  }
  return true
}

function analyzeRaw(buf) {
  const lines = []
  const found = { quoted: [], extras: [] }
  const ok = walkRaw(buf, "root", 0, lines, found)
  return { ok, lines, found }
}

function installRawHook() {
  if (hooked) return
  const original = proto?.Message?.decode
  if (typeof original !== "function") return
  proto.Message.decode = function (reader, ...rest) {
    const out = original.call(this, reader, ...rest)
    try {
      if (reader instanceof Uint8Array && reader.length > 4 && reader.length <= RAW_MAX_BYTES) {
        const now = Date.now()
        rawRing.push({ t: now, buf: Buffer.from(reader) })
        while (rawRing.length > RAW_KEEP || (rawRing[0] && now - rawRing[0].t > RAW_TTL_MS)) rawRing.shift()
      }
    } catch {}
    return out
  }
  hooked = true
}

function findRawByStanza(stanzaId) {
  if (!stanzaId) return null
  const needle = Buffer.from(stanzaId)
  for (let i = rawRing.length - 1; i >= 0; i--) {
    if (rawRing[i].buf.includes(needle)) return rawRing[i]
  }
  return null
}

installRawHook()

function unwrap(message) {
  let m = message
  for (let i = 0; m && i < 6; i++) {
    const next =
      m.ephemeralMessage?.message ||
      m.viewOnceMessage?.message ||
      m.viewOnceMessageV2?.message ||
      m.viewOnceMessageV2Extension?.message ||
      m.documentWithCaptionMessage?.message ||
      m.deviceSentMessage?.message
    if (!next) break
    m = next
  }
  return m || {}
}

function ctxOf(message) {
  const m = unwrap(message)
  for (const v of Object.values(m)) {
    if (v && typeof v === "object" && v.contextInfo) return v.contextInfo
  }
  return null
}

function guessDevice(id = "") {
  if (/^3A.{18}$/.test(id)) return "ios"
  if (/^3E.{20}$/.test(id)) return "web"
  if (/^(.{21}|.{32})$/.test(id)) return "android"
  if (/^(3F|.{18})$/.test(id)) return "desktop"
  return "desconocido"
}

function plain(v, full) {
  if (v == null) return v
  if (typeof v === "bigint") return v.toString()
  if (v instanceof Uint8Array) {
    if (full && v.length <= 64) return `b64:${Buffer.from(v).toString("base64")}`
    return `<bytes ${v.length}>`
  }
  if (typeof v === "object" && "low" in v && "high" in v && "unsigned" in v) return String(v)
  if (Array.isArray(v)) return v.map((x) => plain(x, full))
  if (typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x, full)]))
  }
  return v
}

function treeLines(obj, pad = "", out = [], depth = 0) {
  for (const [k, v] of Object.entries(obj || {})) {
    if (HIDDEN.has(k)) continue
    if (v && typeof v === "object") {
      out.push(`${pad}${k}:`)
      if (depth < 7) treeLines(v, pad + "  ", out, depth + 1)
    } else {
      const s = typeof v === "string" && v.length > 48 ? `${v.slice(0, 48)}…` : v
      out.push(`${pad}${k}: ${s}`)
    }
  }
  return out
}

function detectFormat(inner) {
  const wrap = inner.audioStickerMessage
  if (wrap) {
    const sticker = wrap.message?.stickerMessage || null
    const audio = sticker?.audioMessage || null
    return {
      code: "A",
      label: "audioStickerMessage › message › stickerMessage › audioMessage",
      sticker,
      audio
    }
  }
  if (inner.stickerMessage?.audioMessage) {
    return {
      code: "B",
      label: "stickerMessage con audioMessage adentro",
      sticker: inner.stickerMessage,
      audio: inner.stickerMessage.audioMessage
    }
  }
  if (inner.stickerMessage) {
    return { code: "C", label: "stickerMessage normal (Baileys no ve audio)", sticker: inner.stickerMessage, audio: null }
  }
  return { code: "D", label: "Baileys no reconoció el contenido", sticker: null, audio: null }
}

function box(icon, title, lines) {
  const body = lines.map((l, i) => `${i === lines.length - 1 ? "╰▸" : "├"} ${l}`)
  return [`╭ ${icon} ${title}`, ...body].join("\n")
}

export default async function vsaudio(sock, msg, { isOwner } = {}) {
  const chatId = msg?.key?.remoteJid
  if (!chatId) return

  const isGroup = String(chatId).endsWith("@g.us")
  if (isGroup && !isOwner) return

  try {
    const ctx = ctxOf(msg?.message)
    const quoted = ctx?.quotedMessage

    if (!quoted) {
      await sock.sendMessage(chatId, {
        text: "❌ Responde con este comando al sticker con audio que creaste en WhatsApp."
      }, { quoted: msg })
      return
    }

    const inner = unwrap(quoted)
    const fmt = detectFormat(inner)
    const stanzaId = ctx?.stanzaId || ""
    const reconoce = Boolean(proto?.Message?.AudioStickerMessage)

    const originLines = [
      `Dispositivo (estimado): ${guessDevice(stanzaId)}`,
      `ID: ${stanzaId || "?"}`,
      `Claves del citado: ${Object.keys(quoted).join(", ") || "-"}`
    ]

    const formatLines = [
      `${fmt.code}) ${fmt.label}`,
      `Baileys conoce audioStickerMessage: ${reconoce ? "sí" : "no"}`,
      `Igual al que arma saudio: ${fmt.code === "A" && fmt.audio ? "sí" : "no"}`
    ]

    const sections = [
      "> ⟢ ᴀɴᴀ́ʟɪꜱɪꜱ ᴅᴇ ꜱᴛɪᴄᴋᴇʀ ᴄᴏɴ ᴀᴜᴅɪᴏ ⟣",
      DIV,
      box("📦", "𝗙𝗼𝗿𝗺𝗮𝘁𝗼", formatLines),
      "",
      box("📱", "𝗢𝗿𝗶𝗴𝗲𝗻", originLines)
    ]

    if (fmt.sticker) {
      const s = fmt.sticker
      sections.push("", box("🖼️", "𝗦𝘁𝗶𝗰𝗸𝗲𝗿", [
        `mimetype: ${s.mimetype || "?"}`,
        `tamaño: ${s.width || "?"}x${s.height || "?"} | peso: ${String(s.fileLength ?? "?")} bytes`,
        `animado: ${!!s.isAnimated} | lottie: ${!!s.isLottie} | avatar: ${!!s.isAvatar} | IA: ${!!s.isAiSticker}`,
        `firstFrameLength: ${String(s.firstFrameLength ?? "-")} | premium: ${String(s.premium ?? "-")}`
      ]))
    }

    if (fmt.audio) {
      const a = fmt.audio
      sections.push("", box("🔊", "𝗔𝘂𝗱𝗶𝗼", [
        `mimetype: ${a.mimetype || "?"}`,
        `segundos: ${String(a.seconds ?? "?")} | ptt: ${!!a.ptt} | peso: ${String(a.fileLength ?? "?")} bytes`,
        `waveform: ${a.waveform ? `${a.waveform.length} bytes` : "no"}`
      ]))
    }

    const lines = treeLines(plain(quoted, false))
    sections.push("", box("🌳", "𝗘𝘀𝘁𝗿𝘂𝗰𝘁𝘂𝗿𝗮 (𝗹𝗼 𝗾𝘂𝗲 𝗱𝗲𝗰𝗼𝗱𝗶𝗳𝗶𝗰𝗮 𝗕𝗮𝗶𝗹𝗲𝘆𝘀)", [lines.join("\n") || "(vacía)"]))

    const rawEntry = findRawByStanza(stanzaId)
    let rawQuoted = null
    if (rawEntry) {
      const top = analyzeRaw(rawEntry.buf)
      const quotedBuf = top.found.quoted[0]
      if (quotedBuf) rawQuoted = { buf: quotedBuf, ...analyzeRaw(quotedBuf) }
    }

    if (rawQuoted && rawQuoted.ok) {
      const extras = rawQuoted.found.extras
      const extraLines = extras.length
        ? extras.map((x) => `#${x.n} (tipo ${x.wt})${x.size != null ? ` ${x.size} bytes` : ""}`)
        : ["ninguno"]
      sections.push("", box("🧬", "𝗖𝗮𝗺𝗽𝗼𝘀 𝗲𝘅𝘁𝗿𝗮 (𝗰𝗿𝘂𝗱𝗼)", extraLines))
      const rawLines = rawQuoted.lines.length > 70
        ? [...rawQuoted.lines.slice(0, 70), `… (${rawQuoted.lines.length - 70} líneas más en el JSON)`]
        : rawQuoted.lines
      sections.push("", box("🔬", "𝗕𝘆𝘁𝗲𝘀 𝗼𝗿𝗶𝗴𝗶𝗻𝗮𝗹𝗲𝘀", [rawLines.join("\n")]))
    } else {
      sections.push("", box("🧬", "𝗖𝗿𝘂𝗱𝗼", ["No pude capturar los bytes originales (reinicia el bot y vuelve a responder al sticker)."]))
    }

    sections.push(DIV, "> 📎 El JSON completo va adjunto.")

    await sock.sendMessage(chatId, { text: sections.join("\n") }, { quoted: msg })

    const json = JSON.stringify({
      origen: { stanzaId, participant: ctx?.participant || null, dispositivo: guessDevice(stanzaId) },
      formato: fmt.code,
      baileysConoceAudioStickerMessage: reconoce,
      quotedMessage: plain(quoted, true),
      crudo: rawQuoted && rawQuoted.ok
        ? {
            bytes: rawQuoted.buf.length,
            camposExtra: rawQuoted.found.extras,
            arbol: rawQuoted.lines,
            base64: rawQuoted.buf.toString("base64")
          }
        : null
    }, null, 2)

    await sock.sendMessage(chatId, {
      document: Buffer.from(json),
      mimetype: "application/json",
      fileName: `audio_sticker_${stanzaId || Date.now()}.json`
    }, { quoted: msg })
  } catch (e) {
    console.error("[vsaudio]", e)
    await sock.sendMessage(chatId, { text: `❌ Error: ${e?.message || e}` }, { quoted: msg }).catch(() => {})
  }
}
