// src/commands/golpear.js
import fs from "fs"
import path from "path"

const GIFS_DIR = path.join(process.cwd(), "assets", "gifs", "golpear")

// Lee todos los .mp4 de la carpeta (acepta .mp4, .MP4, .Mp4...)
function listarGifs() {
  try {
    return fs.readdirSync(GIFS_DIR)
      .filter((f) => /\.mp4$/i.test(f))
      .map((f) => path.join(GIFS_DIR, f))
  } catch {
    return []
  }
}

export default async function golpear(sock, msg, { usedPrefix = "." }) {
  const chatId = msg?.key?.remoteJid
  if (!chatId) return

  const sender = msg?.key?.participant || msg?.participant || chatId
  const isGroup = String(chatId).endsWith("@g.us")

  try {
    // 📦 Contexto (menciones / reply)
    const ctxInfo = msg?.message?.extendedTextMessage?.contextInfo || {}

    // 🧭 A quién se golpea
    let who = null
    if (ctxInfo?.mentionedJid?.length) {
      who = ctxInfo.mentionedJid[0]
    } else if (ctxInfo?.participant && ctxInfo.participant !== sender) {
      who = ctxInfo.participant
    }

    const name2 = String(sender).split("@")[0] || "Alguien"
    const name = String(who || "").split("@")[0] || "Alguien"

    // 👊 Reacción
    try { await sock.sendMessage(chatId, { react: { text: "👊", key: msg.key } }) } catch {}

    // Si no menciona a nadie (o se menciona a sí mismo)
    if (!who || who === sender) {
      await sock.sendMessage(chatId, {
        text: `⚠️ *@${name2}*, debes mencionar a alguien para golpear.\n\nEjemplo: ${usedPrefix}golpear @usuario`,
        mentions: [sender]
      }, { quoted: msg })
      return
    }

    const texto =
  `> ⟢ ɢᴏʟᴘᴇ ⟣\n` +
  `┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄\n` +
  `> ╭ 🥊 @${name2}\n` +
  `> ├ ɢᴏʟᴘᴇᴀ ᴀ\n` +
  `> ╰▸ 💥 @${name}\n` +
  `┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄`
    const mentions = isGroup ? [who, sender] : [sender]

    // 🎞 GIF al azar desde assets/gifs/golpear (mp4 con gifPlayback)
    const gifs = listarGifs()

    if (!gifs.length) {
      console.error(`[golpear] no hay gifs .mp4 en ${GIFS_DIR}`)
      await sock.sendMessage(chatId, { text: texto, mentions }, { quoted: msg })
      return
    }

    const gifPath = gifs[Math.floor(Math.random() * gifs.length)]

    await sock.sendMessage(chatId, {
      video: fs.readFileSync(gifPath),
      gifPlayback: true,
      caption: texto,
      mentions
    }, { quoted: msg })

  } catch (error) {
    console.error("[golpear]", error)
    await sock.sendMessage(chatId, {
      text:
        "❌ *Ocurrió un error al ejecutar el comando golpear.*" +
        "\n\n⟣ ©️ 𝓬𝓸𝓹𝔂𝓻𝓲𝓰𝓱𝓽|𝘑𝘊𝘒𝘡𝘐𝘯𝘧𝘪𝘯𝘪𝘵𝘺𝘓𝘰𝘰𝘱\n> ⟣ 𝗖𝗿𝗲𝗮𝘁𝗼𝗿𝘀 & 𝗗𝗲𝘃: 𝐽𝑜𝑠𝑒 𝐶 - 𝐾𝑎𝑡ℎ𝑦 𝑍"
    }, { quoted: msg })
  }
}
