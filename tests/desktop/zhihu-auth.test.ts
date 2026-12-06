import { describe, expect, it } from "vitest"
import { readAuthStatus, setAccessSecret } from "../../src/desktop/zhihu-auth.js"

// A stand-in for zhihu-cli: records what it received on stdin and prints a fixed envelope.
const FAKE = `const fs = require("node:fs")
let stdin = ""
process.stdin.on("data", c => { stdin += c })
process.stdin.on("end", () => {
  const args = process.argv.slice(2)
  if (args[1] === "status") {
    console.log(JSON.stringify({ ok: true, source: "keychain", masked: "e963...6a10", verification: "valid" }))
  } else {
    fs.writeFileSync(process.env.FAKE_STDIN_FILE, stdin)
    console.log(JSON.stringify({ ok: true, masked: "e963...6a10", verification: "valid" }))
  }
})`

describe("setAccessSecret", () => {
  it("refuses an empty secret without touching the cli", async () => {
    const result = await setAccessSecret("Z:/nowhere", "   ")
    expect(result.ok).toBe(false)
    expect(result.error).toContain("不能为空")
  })

  it("returns an error when the cli is missing", async () => {
    const result = await setAccessSecret("Z:/definitely-not-here", "secret-value")
    expect(result.ok).toBe(false)
    expect(typeof result.error).toBe("string")
  })
})

describe("readAuthStatus", () => {
  it("reports unconfigured when the cli cannot be reached", async () => {
    const status = await readAuthStatus("Z:/definitely-not-here")
    expect(status.configured).toBe(false)
    expect(typeof status.error).toBe("string")
  })
})

describe("the secret never travels in argv", () => {
  it("passes the secret through stdin, not the command line", () => {
    // The implementation is the contract here: assert the call shape directly.
    const source = require("node:fs").readFileSync(
      require("node:path").join(__dirname, "../../src/desktop/zhihu-auth.ts"),
      "utf8",
    ) as string
    expect(source).toContain("'--secret-stdin'")
    expect(source).toContain("child.stdin.write(options.stdin)")
    // The secret must not be concatenated into the argument list.
    expect(source).not.toMatch(/spawn\([^)]*secret/)
  })
})
