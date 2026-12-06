import { execFileSync } from "node:child_process"
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs"

function reg(name) {
  const out = execFileSync("reg", ["query", "HKCU\\Environment", "/v", name], { encoding: "utf8" })
  const m = out.match(/REG_\w+\s+(.*)$/m)
  return m ? m[1].trim() : ""
}
const KEY = reg("OPENAI_API_KEY")
const BASE = (reg("OPENAI_BASE_URL") || "https://api.relayrouter.app/v1").replace(/\/$/, "")
const REF = readFileSync("docs/pet-refs/ref-1-full.png")
const MANIFEST = JSON.parse(readFileSync("scripts/pet-poses.json", "utf8"))

const STYLE = [
  "Same character as the input image: identical hand-drawn marker doodle style,",
  "identical thick uneven black outline, identical line weight.",
  "Redraw the whole character in the exact pose described below.",
  "Full body, centred in frame, facing right, same scale as the input.",
  "Pure white background, black ink only. No shadow, no ground, no text.",
].join(" ")

async function frame(action, index, pose) {
  const dir = `.cache/frames/${action}`
  mkdirSync(dir, { recursive: true })
  const out = `${dir}/${String(index).padStart(2, "0")}.png`
  if (existsSync(out)) return "cached"
  const form = new FormData()
  form.append("model", "gpt-image-2")
  form.append("prompt", `${STYLE} Pose: ${pose}`)
  form.append("size", "1024x1024")
  form.append("n", "1")
  form.append("image", new Blob([REF], { type: "image/png" }), "ref.png")
  const res = await fetch(`${BASE}/images/edits`, {
    method: "POST",
    headers: { Authorization: `Bearer ${KEY}` },
    body: form,
  })
  const text = await res.text()
  if (res.status !== 200) { console.log(action, index, "status", res.status, text.slice(0, 120)); return "failed" }
  let json
  try { json = JSON.parse(text) } catch { console.log(action, index, "bad json"); return "failed" }
  const item = (json.data ?? [])[0]
  if (!item?.b64_json) { console.log(action, index, "no image"); return "failed" }
  writeFileSync(out, Buffer.from(item.b64_json, "base64"))
  return "ok"
}

const wanted = process.argv.slice(2)
const todo = wanted.length === 0 || wanted.includes("all")
  ? MANIFEST.actions
  : MANIFEST.actions.filter(a => wanted.includes(a.state))

for (const action of todo) {
  console.log("==", action.state, action.poses.length, "frames")
  for (let i = 0; i < action.poses.length; i++) {
    const status = await frame(action.state, i, action.poses[i])
    console.log(action.state, i, status)
  }
}
console.log("all done")
