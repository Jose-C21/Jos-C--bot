// src/commands/kiss.js
import fs from "fs"
import path from "path"

const GIFS_DIR = path.join(process.cwd(), "assets", "gifs", "kiss")             // beso a una persona
const GIFS_DIR_GRUPAL = path.join(process.cwd(), "assets", "gifs", "kissgrupal") // beso a todo el grupo

// Lee todos los .mp4 de la carpeta (acepta .mp4, .MP4, .Mp4...)
function listarGifs(dir) {
  try {
    return fs.readdirSync(dir)
      .filter((f) => /\.mp4$/i.test(f))
      .map((f) => path.join(dir, f))
  } catch {
    return []
  }
}

export default async function kiss(sock, msg, { usedPrefix = "." }) {
  const chatId = msg?.key?.remoteJid
  if (!chatId) return

  const sender = msg?.key?.participant || msg?.participant || chatId
  const isGroup = String(chatId).endsWith("@g.us")

  try {
    // 📦 Contexto del mensaje
    const ctxInfo = msg?.message?.extendedTextMessage?.contextInfo || {}

    // 🧭 Detectar objetivo
    let who = null
    if (ctxInfo?.mentionedJid?.length) {
      who = ctxInfo.mentionedJid[0]
    } else if (ctxInfo?.participant && ctxInfo.participant !== sender) {
      who = ctxInfo.participant
    }

    const name2 = String(sender).split("@")[0] || "Alguien"
    const name = String(who || "").split("@")[0] || "Alguien"

    // 💋 Reacción
    try { await sock.sendMessage(chatId, { react: { text: "💋", key: msg.key } }) } catch {}

    // 🔒 limpiar -> números
    const limpiarId = (jid) => String(jid || "").replace(/[^0-9]/g, "")

    const objetivo = limpiarId(who)
    const quienBesa = limpiarId(sender)

    // 💞 CONFIGURACIÓN DE BESOS RESTRINGIDOS (tal cual tu código)
    const kissProtegidos = {
      // Kathy: solo José y Dalila pueden besarla
      "18057074359": ["50433543542", "573043427408", "573244228271"],
      // Kathy LID: solo José LID y Dalila LIDs
      "19580839829625": ["111651969888394", "129004208173107", "245921723977797"],

      // José: nadie puede besarte excepto Kathy
      "50433543542": ["18057074359"],          // tu número actual -> solo Kathy
      "111651969888394": ["19580839829625"]    // tu LID actual -> solo Kathy LID
    }

    // 🔐 Verificación de protección (solo si hay objetivo)
    if (objetivo && kissProtegidos[objetivo]) {
      const listaPermitidos = kissProtegidos[objetivo]
      if (!listaPermitidos.includes(quienBesa)) {
        await sock.sendMessage(chatId, {
          text: `🚫 *@${name2}*, no tienes permiso para besar a *@${name}* 💢`,
          mentions: who ? [sender, who] : [sender]
        }, { quoted: msg })
        return
      }
    }

    // 💕 Beso a una persona, o a todo el grupo si no menciona a nadie
    const dirigido = !!(who && who !== sender)

    const str = dirigido
      ? `> ⟢ ᴋɪꜱꜱ ⟣\n` +
        `┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄\n` +
        `> ╭ 💋 @${name2}\n` +
        `> ├ ʙᴇꜱᴀ ᴀ\n` +
        `> ╰▸ 💞 @${name}\n` +
        `┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄`
      : `> ⟢ ʙᴇꜱᴏꜱ ᴀʟ ɢʀᴜᴘᴏ ⟣\n` +
        `┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄\n` +
        `> ╭ 💋 @${name2}\n` +
        `> ├ ᴛɪʀᴀ ʙᴇꜱᴏꜱ ᴀ\n` +
        `> ╰▸ 💞 ᴛᴏᴅᴏꜱ 😘\n` +
        `┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄`

    const mentions = isGroup && who ? [who, sender] : [sender]

    // 🎀 GIF al azar (mp4 con gifPlayback): kiss = persona, kissgrupal = grupo
    const carpeta = dirigido ? GIFS_DIR : GIFS_DIR_GRUPAL
    const lista = listarGifs(carpeta)

    if (!lista.length) {
      console.error(`[kiss] no hay gifs .mp4 en ${carpeta}`)
      await sock.sendMessage(chatId, { text: str, mentions }, { quoted: msg })
      return
    }

    const gifPath = lista[Math.floor(Math.random() * lista.length)]

    // 📤 Enviar
    await sock.sendMessage(chatId, {
      video: fs.readFileSync(gifPath),
      gifPlayback: true,
      caption: str,
      mentions
    }, { quoted: msg })

  } catch (error) {
    console.error("[kiss]", error)
    await sock.sendMessage(chatId, {
      text:
        "❌ *Ocurrió un error al ejecutar el comando kiss.*" +
        "\n\n⟣ ©️ 𝓬𝓸𝓹𝔂𝓻𝓲𝓰𝓱𝓽|𝘑𝘊𝘒𝘡𝘐𝘯𝘧𝘪𝘯𝘪𝘵𝘺𝘓𝘰𝘰𝘱\n> ⟣ 𝗢𝘄𝗻𝗲𝗿: 𝐽𝑜𝑠𝑒 𝐶 - 𝐾𝑎𝑡ℎ𝑦 𝑍"
    }, { quoted: msg })
  }
}
