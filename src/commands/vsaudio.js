import { proto } from "baileys"

const DIV = "┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄"
const HIDDEN = new Set([
  "url", "directPath", "fileSha256", "fileEncSha256", "mediaKey", "waveform",
  "firstFrameSidecar", "pngThumbnail", "jpegThumbnail", "streamingSidecar", "e2EeMediaKey"
])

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
    sections.push("", box("🌳", "𝗘𝘀𝘁𝗿𝘂𝗰𝘁𝘂𝗿𝗮", [lines.join("\n") || "(vacía)"]))
    sections.push(DIV, "> 📎 El JSON completo va adjunto.")

    await sock.sendMessage(chatId, { text: sections.join("\n") }, { quoted: msg })

    const json = JSON.stringify({
      origen: { stanzaId, participant: ctx?.participant || null, dispositivo: guessDevice(stanzaId) },
      formato: fmt.code,
      baileysConoceAudioStickerMessage: reconoce,
      quotedMessage: plain(quoted, true)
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
