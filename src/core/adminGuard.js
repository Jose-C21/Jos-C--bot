import config from "../config.js"
import { jidToNumber } from "../utils/jid.js"

const SIGNATURE =
  "\n\n⟣ ©️ 𝓬𝓸𝓹𝔂𝓻𝓲𝓰𝓱𝓽|𝘑𝘊𝘒𝘡𝘐𝘯𝘧𝘪𝘯𝘪𝘵𝘺𝘓𝘰𝘰𝘱\n> ⟣ 𝗖𝗿𝗲𝗮𝘁𝗼𝗿𝘀 & 𝗗𝗲𝘃: 𝐽𝑜𝑠𝑒 𝐶 - 𝐾𝑎𝑡ℎ𝑦 𝑍"

const OWN_TTL = 20000
const DUP_TTL = 6000

const ownMarks = new Map()
const recentEvents = new Map()

const nums = (...jids) => jids.filter(Boolean).map(jidToNumber).filter(Boolean)
const tag = (jid) => `@${jidToNumber(jid)}`

function ownerSet() {
  return new Set([...(config.owners || []), ...(config.ownersLid || [])].map(String))
}

function botNumberSet(sock) {
  return new Set(nums(sock?.user?.id, sock?.user?.lid))
}

function sweep(map) {
  const now = Date.now()
  for (const [k, exp] of map) if (exp <= now) map.delete(k)
}

function toTarget(p) {
  const id = typeof p === "string" ? p : String(p?.id || "")
  const pn = typeof p === "string" ? "" : String(p?.phoneNumber || "")
  const ids = [...new Set([id, pn].filter(Boolean))]
  return { ids, show: pn || id, nums: nums(...ids) }
}

function markOwn(groupId, action, targets) {
  const exp = Date.now() + OWN_TTL
  for (const t of targets) {
    for (const n of t.nums) ownMarks.set(`${groupId}|${action}|${n}`, exp)
  }
}

function consumeOwn(groupId, action, targets) {
  sweep(ownMarks)
  const keysPerTarget = targets.map(t => t.nums.map(n => `${groupId}|${action}|${n}`))
  const allMarked = keysPerTarget.length > 0 &&
    keysPerTarget.every(keys => keys.some(k => ownMarks.has(k)))
  if (!allMarked) return false
  for (const keys of keysPerTarget) for (const k of keys) ownMarks.delete(k)
  return true
}

async function resolveAuthorIds(sock, author, authorPn) {
  const ids = new Set([author, authorPn].filter(Boolean))
  try {
    const mapping = sock?.signalRepository?.lidMapping
    if (mapping && String(author).endsWith("@lid") && typeof mapping.getPNForLID === "function") {
      const pn = await Promise.race([
        mapping.getPNForLID(author),
        new Promise(r => setTimeout(() => r(null), 400))
      ])
      if (pn) ids.add(pn)
    }
  } catch {}
  return [...ids]
}

async function applyOne(sock, groupId, candidates, action) {
  let lastStatus = "error"
  for (const jid of candidates) {
    try {
      const res = await sock.groupParticipantsUpdate(groupId, [jid], action)
      const status = String(res?.[0]?.status ?? "200")
      if (status === "200") return { ok: true }
      lastStatus = status
    } catch (e) {
      lastStatus = String(e?.output?.statusCode || e?.data || e?.message || "error")
    }
  }
  return { ok: false, status: lastStatus }
}

function failReason(status, isCreator) {
  if (isCreator) return "es el creador del grupo"
  if (status === "403") return "no tengo permisos"
  if (status === "404") return "ya no está en el grupo"
  return `error ${status}`
}

function isCreatorOf(md, numbers) {
  const parts = md?.participants || []
  return parts.some(p =>
    p?.admin === "superadmin" &&
    nums(p.id, p.phoneNumber).some(n => numbers.includes(n))
  )
}

const DIV = "┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄┄"

function tree(lines) {
  return lines.map((l, i) => `${i === lines.length - 1 ? "╰▸" : "├"} ${l}`).join("\n")
}

function buildMessage({ groupName, authorTag, promoted, targetTags, results }) {
  const verb = promoted ? "𝗗𝗶𝗼 𝗮𝗱𝗺𝗶𝗻𝗶𝘀𝘁𝗿𝗮𝗰𝗶𝗼́𝗻" : "𝗤𝘂𝗶𝘁𝗼 𝗮𝗱𝗺𝗶𝗻𝗶𝘀𝘁𝗿𝗮𝗰𝗶𝗼́𝗻"
  return [
    "> ⟢ ᴘʀᴏᴛᴇᴄᴄɪᴏ́ɴ ᴅᴇ ᴀᴅᴍɪɴꜱ ⟣",
    DIV,
    "╭ 🚨 𝗔𝗰𝗰𝗶𝗼́𝗻 𝗻𝗼 𝗮𝘂𝘁𝗼𝗿𝗶𝘇𝗮𝗱𝗮",
    "╰▸ 𝗦𝗶𝗻 𝘀𝗲𝗿 𝗼𝘄𝗻𝗲𝗿",
    "",
    "╭ 🛡️ 𝗔𝗱𝗺𝗶𝗻",
    `├ ${authorTag}`,
    `├ ${verb}`,
    `╰▸ 𝗮 ${targetTags}`,
    "",
    "╭ 🔧 𝗖𝗼𝗿𝗿𝗲𝗰𝗰𝗶𝗼́𝗻",
    tree(results),
    "",
    "╭ 🏠 𝗚𝗿𝘂𝗽𝗼",
    `╰▸ ${groupName}`,
    DIV,
    "> ⚠️ ꜱᴏʟᴏ ʟᴏꜱ ᴏᴡɴᴇʀꜱ ᴘᴜᴇᴅᴇɴ ᴅᴀʀ ᴏ ǫᴜɪᴛᴀʀ ᴀᴅᴍɪɴ."
  ].join("\n") + SIGNATURE
}

function buildBotDemotedMessage({ groupName, authorTag }) {
  return [
    "> ⟢ ᴀᴅᴍɪɴ ʀᴇᴛɪʀᴀᴅᴏ ᴀʟ ʙᴏᴛ ⟣",
    DIV,
    "╭ 🛡️ 𝗔𝗱𝗺𝗶𝗻",
    `├ ${authorTag}`,
    "╰▸ 𝗠𝗲 𝗾𝘂𝗶𝘁𝗼́ 𝗲𝗹 𝗮𝗱𝗺𝗶𝗻",
    "",
    "╭ 🏠 𝗚𝗿𝘂𝗽𝗼",
    `╰▸ ${groupName}`,
    DIV,
    "> ⚠️ ɴᴏ ᴘᴜᴇᴅᴏ ʀᴇᴠᴇʀᴛɪʀ ɴᴀᴅᴀ ʜᴀꜱᴛᴀ ǫᴜᴇ ᴜɴ ᴏᴡɴᴇʀ ᴍᴇ ᴅᴇᴠᴜᴇʟᴠᴀ ᴇʟ ᴀᴅᴍɪɴ."
  ].join("\n") + SIGNATURE
}

export function isBotAuthor(sock, author, authorPn) {
  if (!author && !authorPn) return false
  const bots = botNumberSet(sock)
  return nums(author, authorPn).some(n => bots.has(n))
}

export async function adminSecurityGuard(sock, update) {
  try {
    const { id: groupId, participants = [], action, author, authorPn } = update || {}

    if (!groupId || !String(groupId).endsWith("@g.us")) return false
    if (action !== "promote" && action !== "demote") return false
    if (!participants.length || !author) return false

    const owners = ownerSet()
    const bots = botNumberSet(sock)

    const authorNums = nums(author, authorPn)
    if (authorNums.some(n => bots.has(n))) return false
    if (authorNums.some(n => owners.has(n))) return false

    const targets = participants.map(toTarget).filter(t => t.ids.length)
    if (!targets.length) return false

    if (consumeOwn(groupId, action, targets)) return true

    const authorIds = await resolveAuthorIds(sock, author, authorPn)
    const allAuthorNums = nums(...authorIds)
    if (allAuthorNums.some(n => bots.has(n))) return false
    if (allAuthorNums.some(n => owners.has(n))) return false

    sweep(recentEvents)
    const dupKey = `${groupId}|${action}|${allAuthorNums[0]}|${targets.flatMap(t => t.nums).sort().join(",")}`
    if (recentEvents.has(dupKey)) return true
    recentEvents.set(dupKey, Date.now() + DUP_TTL)

    const isBotT = (t) => t.nums.some(n => bots.has(n))
    const isOwnerT = (t) => t.nums.some(n => owners.has(n))
    const isSelfT = (t) => t.nums.some(n => allAuthorNums.includes(n))

    const authorT = { ids: authorIds, nums: allAuthorNums }
    const authorTag = tag(author)
    const authorShow = authorPn || author

    if (action === "demote") {
      const botHit = targets.some(isBotT)
      const selfHit = targets.some(isSelfT)
      const restore = targets.filter(t => !isBotT(t) && !isSelfT(t))

      if (botHit) {
        const md = await sock.groupMetadata(groupId).catch(() => null)
        const groupName = (md?.subject || "este grupo").trim()
        const text = buildBotDemotedMessage({ groupName, authorTag })
        await sock.sendMessage(groupId, { text, mentions: [author, authorShow] }).catch(() => {})
        return true
      }

      if (!restore.length) return false

      markOwn(groupId, "promote", restore)
      if (!selfHit) markOwn(groupId, "demote", [authorT])

      const [md, authorRes, ...restoreRes] = await Promise.all([
        sock.groupMetadata(groupId).catch(() => null),
        selfHit ? Promise.resolve({ ok: true }) : applyOne(sock, groupId, authorIds, "demote"),
        ...restore.map(t => applyOne(sock, groupId, t.ids, "promote"))
      ])

      const groupName = (md?.subject || "este grupo").trim()
      const creator = isCreatorOf(md, allAuthorNums)

      const results = restore.map((t, i) =>
        restoreRes[i].ok
          ? `✅ ${tag(t.show)} recuperó el admin`
          : `❌ No pude devolverle el admin a ${tag(t.show)} (${failReason(restoreRes[i].status, false)})`
      )
      if (!selfHit) {
        results.push(
          authorRes.ok
            ? `✅ ${authorTag} perdió el admin`
            : `❌ No pude quitarle el admin a ${authorTag} (${failReason(authorRes.status, creator)})`
        )
      }

      const text = buildMessage({
        groupName,
        authorTag,
        promoted: false,
        targetTags: restore.map(t => tag(t.show)).join(", "),
        results
      })

      await sock.sendMessage(groupId, {
        text,
        mentions: [...new Set([author, authorShow, ...restore.map(t => t.show)])]
      }).catch(() => {})

      return true
    }

    const realTargets = targets.filter(t => !isBotT(t))
    if (!realTargets.length) return false

    const punish = realTargets.filter(t => !isOwnerT(t))
    const kept = realTargets.filter(isOwnerT)

    markOwn(groupId, "demote", [authorT, ...punish])

    const [md, authorRes, ...punishRes] = await Promise.all([
      sock.groupMetadata(groupId).catch(() => null),
      applyOne(sock, groupId, authorIds, "demote"),
      ...punish.map(t => applyOne(sock, groupId, t.ids, "demote"))
    ])

    const groupName = (md?.subject || "este grupo").trim()
    const creator = isCreatorOf(md, allAuthorNums)

    const results = [
      authorRes.ok
        ? `✅ ${authorTag} perdió el admin`
        : `❌ No pude quitarle el admin a ${authorTag} (${failReason(authorRes.status, creator)})`
    ]
    punish.forEach((t, i) => {
      results.push(
        punishRes[i].ok
          ? `✅ ${tag(t.show)} perdió el admin`
          : `❌ No pude quitarle el admin a ${tag(t.show)} (${failReason(punishRes[i].status, isCreatorOf(md, t.nums))})`
      )
    })
    for (const t of kept) results.push(`👑 ${tag(t.show)} es owner y conserva el admin`)

    const text = buildMessage({
      groupName,
      authorTag,
      promoted: true,
      targetTags: realTargets.map(t => tag(t.show)).join(", "),
      results
    })

    await sock.sendMessage(groupId, {
      text,
      mentions: [...new Set([author, authorShow, ...realTargets.map(t => t.show)])]
    }).catch(() => {})

    return true
  } catch (e) {
    console.error("[adminSecurityGuard] error:", e)
    return false
  }
}
