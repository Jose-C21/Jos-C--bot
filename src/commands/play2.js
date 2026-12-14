import yts from "yt-search"
import axios from "axios"

// API de prueba (Sylphy ytdl). Se puede cambiar con la variable SYLPHY_KEY
const API = "https://sylphyy.xyz/download/ytdl"
const API_KEY = process.env.SYLPHY_KEY || "sylph-aa4117ac"

function signature() {
  return `⟣ ©️ 𝓬𝓸𝓹𝔂𝓻𝓲𝓰𝓱𝓽|𝘑𝘊𝘒𝘡𝘐𝘯𝘧𝘪𝘯𝘪𝘵𝘺𝘓𝘰𝘰𝘱
> ⟣ 𝗖𝗿𝗲𝗮𝘁𝗼𝗿𝘀 & 𝗗𝗲𝘃: 𝐽𝑜𝑠𝑒 𝐶 - 𝐾𝑎𝑡ℎ𝑦 𝑍`
}

// Pide el link de audio a la API nueva. Si con q falla, reintenta sin q.
async function pedirAudio(ytUrl, calidad) {
  const intentos = [{ q: calidad }, {}]
  let ultimo = null
  for (const extra of intentos) {
    try {
      const { data } = await axios.get(API, {
        params: { url: ytUrl, mode: "audio", ...extra },
        headers: { "X-API-Key": API_KEY },
        timeout: 45000
      })
      console.log("[play2] respuesta API:", JSON.stringify(data).slice(0, 400))
      if (data?.status && data?.result?.dl_url) return data.result
      ultimo = data
    } catch (e) {
      ultimo = e?.response?.data || e.message
      console.error("[play2] error API:", e?.response?.status || "", ultimo)
    }
  }
  throw new Error("La API no devolvió link: " + JSON.stringify(ultimo).slice(0, 200))
}

export default async function play2(sock, msg, { args = [], usedPrefix = "." } = {}) {
  const chatId = msg?.key?.remoteJid
  if (!chatId) return

  const text = args.join(" ").trim()
  if (!text) {
    return sock.sendMessage(chatId, {
      text: `✳️ Uso:\n*${usedPrefix}play2* <título o artista>\n\n${signature()}`
    }, { quoted: msg })
  }

  try {
    await sock.sendMessage(chatId, { react: { text: "⏳", key: msg.key } })

    const res = await yts(text)
    const video = res?.videos?.[0]
    if (!video) throw new Error("Sin resultados")

    const t0 = Date.now()
    const r = await pedirAudio(video.url, "128")
    const tApi = ((Date.now() - t0) / 1000).toFixed(1)

    const t1 = Date.now()
    const bin = await axios.get(r.dl_url, { responseType: "arraybuffer", timeout: 90000, maxRedirects: 5 })
    const buf = Buffer.from(bin.data)
    const tDl = ((Date.now() - t1) / 1000).toFixed(1)
    if (buf.length < 10000) throw new Error(`Audio inválido (${buf.length} bytes)`)

    console.log(`[play2] API ${tApi}s | descarga ${tDl}s | ${(buf.length / 1024 / 1024).toFixed(2)} MB`)

    await sock.sendMessage(chatId, {
      image: { url: video.image || video.thumbnail || r.thumb },
      caption:
        `🔘 TITULO: ${r.title || video.title}\n\n` +
        `🔘 ARTISTA: ${video.author?.name || "Desconocido"}\n\n` +
        `🔘 DURACION: ${video.timestamp || r.duration}\n\n` +
        `🧪 *play2* · API Sylphy ytdl · ${tApi}s + ${tDl}s\n\n` +
        signature()
    }, { quoted: msg })

    await sock.sendMessage(chatId, { audio: buf, mimetype: "audio/mpeg" }, { quoted: msg })
    await sock.sendMessage(chatId, { react: { text: "✅", key: msg.key } })
  } catch (e) {
    console.error("[play2]", e?.message || e)
    await sock.sendMessage(chatId, { react: { text: "❌", key: msg.key } }).catch(() => {})
    await sock.sendMessage(chatId, {
      text: `❌ *play2 falló:* ${String(e?.message || e).slice(0, 200)}`
    }, { quoted: msg }).catch(() => {})
  }
}
