import fs from "fs"
import path from "path"
import { jidToNumber } from "../utils/jid.js"

const DATA_DIR = path.join(process.cwd(), "data")
const CONTEO_PATH = path.join(DATA_DIR, "conteo.json")

function ensureFile() {
  const dir = path.dirname(CONTEO_PATH)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  if (!fs.existsSync(CONTEO_PATH)) fs.writeFileSync(CONTEO_PATH, "{}")
}

function readDB() {
  ensureFile()
  return JSON.parse(fs.readFileSync(CONTEO_PATH))
}

function writeDB(db) {
  fs.writeFileSync(CONTEO_PATH, JSON.stringify(db, null, 2))
}

export default async function sumar(sock, msg, { args, isOwner }) {
  const chatId = msg.key.remoteJid
  const isGroup = String(chatId).endsWith("@g.us")

  if (!isGroup) {
    await sock.sendMessage(chatId, {
      text: "❌ Este comando solo funciona en grupos."
    }, { quoted: msg })
    return
  }

  if (!isOwner) {
    await sock.sendMessage(chatId, {
      text: "❌ Solo el owner puede usar este comando."
    }, { quoted: msg })
    return
  }

  const contextInfo = msg.message?.extendedTextMessage?.contextInfo || {}
  const mentioned = contextInfo.mentionedJid || []
  const quotedParticipant = contextInfo.participant

  const targetJid = mentioned[0] || quotedParticipant

  if (!targetJid) {
    await sock.sendMessage(chatId, {
      text: "❌ Debes mencionar o responder al usuario.\nEjemplo:\n.sumar @usuario 100\n(o responde su mensaje con .sumar 100)"
    }, { quoted: msg })
    return
  }

  const cantidadRaw = mentioned.length
    ? args[1]
    : args.find(a => /^\d+$/.test(a))
  const cantidad = Number(cantidadRaw)

  if (!cantidad || cantidad <= 0) {
    await sock.sendMessage(chatId, {
      text: "❌ Cantidad inválida."
    }, { quoted: msg })
    return
  }

  const db = readDB()

  if (!db[chatId]) db[chatId] = {}
  if (!db[chatId][targetJid]) db[chatId][targetJid] = 0

  db[chatId][targetJid] += cantidad

  writeDB(db)

  const num = jidToNumber(targetJid)

  await sock.sendMessage(chatId, {
    text: `> ✅ ꜱᴇ ᴀɢʀᴇɢᴀʀᴏɴ *${cantidad}* ᴍᴇɴꜱᴀᴊᴇꜱ ᴀ @${num}`,
    mentions: [targetJid]
  }, { quoted: msg })
}