import fs from "fs"
import path from "path"
import yts from "yt-search"
import https from "https"
import axios from "axios"
import { createCanvas, loadImage } from "canvas"
import config from "../config.js"

const DVYER_APIKEY = "dvyer090168434816"
const DVYER_API = "https://dvyer-api.com/ytmp3"

const SYLPHY_APIKEY = "sylph-aa4117ac"
const SYLPHY_API = "https://sylphyy.xyz/download/v2/ytmp3"

const RAPID_HOST = "youtube-info-download-api.p.rapidapi.com"
const RAPID_KEY = process.env.RAPIDAPI_KEY || "8b004a7ff9msh658214a8fb106f2p1213c3jsn5047c465b710"
const RAPID_HEADERS = { "x-rapidapi-host": RAPID_HOST, "x-rapidapi-key": RAPID_KEY }

const THUMB_URL = "https://i.postimg.cc/zvGnpW8F/7-C5-CF8-AB-92-E7-45-F5-89-D5-97291-B10761-D.png"

function parsearYT(html) {
  const m = html.match(/var ytInitialData = (\{.*?\});<\/script>/s)
  if (!m) return []
  const data = JSON.parse(m[1])
  const secs = data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || []
  const out = []
  for (const sec of secs) {
    for (const it of sec?.itemSectionRenderer?.contents || []) {
      const v = it.videoRenderer
      if (!v?.videoId) continue
      const ts = v.lengthText?.simpleText || ""
      const seconds = ts ? ts.split(":").reduce((a, b) => a * 60 + Number(b), 0) : 0
      const thumbs = v.thumbnail?.thumbnails || []
      out.push({
        title: v.title?.runs?.[0]?.text || "",
        url: `https://www.youtube.com/watch?v=${v.videoId}`,
        seconds,
        timestamp: ts,
        views: Number(String(v.viewCountText?.simpleText || "").replace(/\D/g, "")) || 0,
        ago: v.publishedTimeText?.simpleText || "",
        author: { name: v.ownerText?.runs?.[0]?.text || "" },
        image: thumbs.length ? thumbs[thumbs.length - 1].url : ""
      })
    }
  }
  return out
}

function buscarYT(q) {
  return new Promise((resolve, reject) => {
    const req = https.get({
      host: "www.youtube.com",
      path: `/results?search_query=${encodeURIComponent(q)}&hl=en&gl=US`,
      maxHeaderSize: 262144,
      headers: {
        "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "accept-language": "en-US,en;q=0.9",
        cookie: "CONSENT=YES+1; SOCS=CAI"
      }
    }, res => {
      const chunks = []
      res.on("data", c => chunks.push(c))
      res.on("end", () => {
        try { resolve({ videos: parsearYT(Buffer.concat(chunks).toString("utf8")) }) } catch (e) { reject(e) }
      })
    })
    req.on("error", reject)
    req.setTimeout(15000, () => req.destroy(new Error("timeout")))
  })
}

function formatearTiempo(segundos) {
  if (!segundos || isNaN(segundos)) return "0:00"
  const m = Math.floor(segundos / 60)
  const s = segundos % 60
  return `${m}:${s.toString().padStart(2, "0")}`
}

function dividirTexto(ctx, text, maxWidth) {
  let words = (text || "").split(" ")
  let lines = []
  let line = ""
  for (let word of words) {
    let test = line + word + " "
    if (ctx.measureText(test).width > maxWidth) {
      lines.push(line.trim())
      line = word + " "
    } else {
      line = test
    }
  }
  lines.push(line.trim())
  return lines.slice(0, 2)
}

async function generarCard({ title, artist, duration, thumbnail }) {
  const canvas = createCanvas(1024, 1024)
  const ctx = canvas.getContext("2d")

  const bg = await loadImage(path.join(process.cwd(), "assets", "player5.png"))
  ctx.drawImage(bg, 0, 0, 1024, 1024)

  let portada
  try {
    portada = await loadImage(thumbnail)
  } catch {
    portada = await loadImage(THUMB_URL)
  }

  const size = 200
  const x = 412
  const y = 425
  const imgRatio = portada.width / portada.height

  let drawWidth = size
  let drawHeight = size
  let offsetX = 0
  let offsetY = 0

  if (imgRatio > 1) {
    drawWidth = size * imgRatio
    offsetX = -(drawWidth - size) / 2
  } else {
    drawHeight = size / imgRatio
    offsetY = -(drawHeight - size) / 2
  }

  offsetY += 28

  ctx.save()
  ctx.beginPath()
  ctx.roundRect(x, y, size, size, 25)
  ctx.clip()
  ctx.drawImage(portada, x + offsetX, y + offsetY, drawWidth, drawHeight)
  ctx.restore()

  ctx.textAlign = "center"
  ctx.fillStyle = "#ffffff"
  ctx.font = "bold 28px Sans"
  ctx.fillText(artist, 512, 670)

  ctx.fillStyle = "#ff2e2e"
  ctx.font = "bold 26px Sans"
  const lines = dividirTexto(ctx, title, 700)
  ctx.fillText(lines[0] || "", 512, 710)
  if (lines[1]) ctx.fillText(lines[1], 512, 745)

  ctx.fillStyle = "#b3b3b3"
  ctx.font = "24px Sans"
  ctx.textAlign = "left"
  ctx.fillText("0:00", 140, 820)
  ctx.textAlign = "right"
  ctx.fillText(duration, 880, 820)

  return canvas.toBuffer("image/png")
}

function trad(en = "") {
  const raw = String(en || "").replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim()
  if (!raw) return "fecha desconocida"
  const s = raw.toLowerCase()
  const es = s.match(/hace .+$/)
  if (es) return es[0]
  if (/^(just now|now)$/.test(s)) return "hace un momento"
  const m = s.match(/(\d+)\s*(years?|yrs?|y|months?|mos?|weeks?|wks?|w|days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\s*ago/)
  if (!m) return raw
  const n = +m[1], k = m[2].slice(0, 2) === "mo" ? "mo" : m[2][0]
  const u = { y: ["año","años"], mo: ["mes","meses"], w: ["semana","semanas"], d: ["día","días"], h: ["hora","horas"], m: ["minuto","minutos"], s: ["segundo","segundos"] }[k]
  return `hace ${n} ${n === 1 ? u[0] : u[1]}`
}

function safeFileName(name = "") {
  return name.replace(/[^a-zA-Z0-9]/g, "_").slice(0, 50) || "audio"
}

async function fetchBuffer(url) {
  const r = await fetch(url)
  return Buffer.from(await r.arrayBuffer())
}

function signature() {
  return `⟣ ©️ 𝓬𝓸𝓹𝔂𝓻𝓲𝓰𝓱𝓽|𝘑𝘊𝘒𝘡𝘐𝘯𝘧𝘪𝘯𝘪𝘵𝘺𝘓𝘰𝘰𝘱
> ⟣ 𝗖𝗿𝗲𝗮𝘁𝗼𝗿𝘀 & 𝗗𝗲𝘃: 𝐽𝑜𝑠𝑒 𝐶 - 𝐾𝑎𝑡ℎ𝑦 𝑍`
}

/* 1️⃣ DVYER NUEVO: pide el link y reintenta hasta que el audio esté listo */
async function dvyerAudio(ytUrl) {
  try {
    const { data } = await axios.get(DVYER_API, {
      params: { mode: "link", url: ytUrl, apikey: DVYER_APIKEY },
      timeout: 30000
    })

    const link = data?.ok && (data.download_url || data.stream_url || data.url)
    if (!link) return null

    for (let i = 0; i < 15; i++) {
      try {
        const r = await axios.get(link, {
          responseType: "arraybuffer",
          timeout: 60000,
          validateStatus: () => true
        })
        const ct = String(r.headers["content-type"] || "")
        if (r.status === 200 && /audio|octet-stream/.test(ct) && r.data.length > 10000) {
          return Buffer.from(r.data)
        }
      } catch {}
      await new Promise(r => setTimeout(r, 3000))
    }
  } catch (err) {
    console.error("❌ ERROR DVYER:", err?.response?.data || err.message)
  }
  return null
}

/* 2️⃣ RAPIDAPI: download -> progress (hasta 1000) -> download_url (MP3) */
async function rapidAudio(ytUrl) {
  try {
    const { data: st } = await axios.get(`https://${RAPID_HOST}/ajax/download.php`, {
      params: { format: "mp3", url: ytUrl },
      headers: RAPID_HEADERS,
      timeout: 30000
    })
    if (!st?.id && !st?.progress_url && !st?.download_url) {
      console.error("❌ RAPID START:", JSON.stringify(st).slice(0, 500))
      return null
    }
    const pUrl = st.progress_url || `https://${RAPID_HOST}/ajax/progress.php?id=${st.id}`
    const pHeaders = st.progress_url ? undefined : RAPID_HEADERS
    let dl = st.download_url || null
    for (let i = 0; i < 40 && !dl; i++) {
      await new Promise(r => setTimeout(r, 3000))
      try {
        const { data: p } = await axios.get(pUrl, { headers: pHeaders, timeout: 20000 })
        if (Number(p?.progress) >= 1000 && p?.success && p?.download_url) dl = p.download_url
      } catch (e) {
        console.error("❌ RAPID PROGRESS:", e?.response?.status || e.message)
      }
    }
    if (!dl) return null
    const r = await axios.get(dl, { responseType: "arraybuffer", timeout: 90000, maxRedirects: 5 })
    const buf = Buffer.from(r.data)
    return buf.length > 10000 ? buf : null
  } catch (err) {
    console.error("❌ ERROR RAPID:", err?.response?.status || "", err?.response?.data?.message || err.message)
    return null
  }
}

/* 3️⃣ SYLPHY: respaldo */
async function sylphyAudio(ytUrl) {
  try {
    const { data } = await axios.get(
      `${SYLPHY_API}?url=${encodeURIComponent(ytUrl)}&api_key=${SYLPHY_APIKEY}`,
      { timeout: 30000 }
    )
    const dl = data?.status && data?.result?.dl_url
    if (!dl) return null
    const bin = await axios.get(dl, { responseType: "arraybuffer", timeout: 60000 })
    return Buffer.from(bin.data)
  } catch (err) {
    console.error("❌ ERROR SYLPHY:", err?.response?.data || err.message)
    return null
  }
}

export default async function play(sock, msg, { args, usedPrefix = "." }) {

  const chatId = msg?.key?.remoteJid
  if (!chatId) return

  const text = (args || []).join(" ").trim()

  const cacheDir = path.join(process.cwd(), "cache", "play")
  if (!fs.existsSync(cacheDir)) fs.mkdirSync(cacheDir, { recursive: true })

  if (!text) {
    await sock.sendMessage(chatId, {
      text: `✳️ Uso:\n*${usedPrefix}play* <título o artista>\n\n${signature()}`
    }, { quoted: msg })
    return
  }

  try {

    await sock.sendMessage(chatId, { react: { text: "⏳", key: msg.key } })

    const res = await yts(text).catch(() => buscarYT(text))
    if (!res?.videos?.length) throw "Sin resultados"

    const video = res.videos[0]

    const title = video.title
    const ytUrl = video.url

    const duration = video.seconds
      ? formatearTiempo(video.seconds)
      : video.timestamp

    const views = video.views || 0
    const subido = trad(video.uploadedAt || video.ago || "")
    const allArtists = video.author?.name || "Artista desconocido"

    const clean = safeFileName(title)
    const filePath = path.join(cacheDir, `${clean}.mp3`)

    const finalCaption =
      `🔘 TITULO: ${title}\n\n` +
      `🔘 ARTISTA: ${allArtists}\n\n` +
      `🔘 DURACION: ${duration}\n\n` +
      `👁 ${Number(views).toLocaleString()} • 📅 ${subido}\n\n` +
      signature()

    const bufferImg = await generarCard({
      title,
      artist: allArtists,
      duration,
      thumbnail: video.image || video.thumbnail
    })

    await sock.sendMessage(chatId, {
      image: bufferImg,
      caption: finalCaption
    }, { quoted: msg })

    if (fs.existsSync(filePath)) {
      await sock.sendMessage(chatId, {
        audio: fs.readFileSync(filePath),
        mimetype: "audio/mpeg"
      }, { quoted: msg })

      await sock.sendMessage(chatId, { react: { text: "⚡", key: msg.key } })
      return
    }

    let audioBuf = await dvyerAudio(ytUrl)
    if (!audioBuf) audioBuf = await rapidAudio(ytUrl)
    if (!audioBuf) audioBuf = await sylphyAudio(ytUrl)
    if (!audioBuf) throw "No se pudo obtener audio"

    fs.writeFileSync(filePath, audioBuf)

    await sock.sendMessage(chatId, {
      audio: audioBuf,
      mimetype: "audio/mpeg"
    }, { quoted: msg })

    await sock.sendMessage(chatId, { react: { text: "✅", key: msg.key } })

  } catch (e) {

    console.error("❌ ERROR PLAY:", e)

    await sock.sendMessage(chatId, {
      text: `❌ Error: ${e}`
    }, { quoted: msg })

    await sock.sendMessage(chatId, { react: { text: "❌", key: msg.key } })
  }
}
