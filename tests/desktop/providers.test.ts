import { describe, expect, it, vi } from "vitest"
import { DEFAULT_LIST_URL, PROVIDERS, listModels, parseModelsResponse, providerFor } from "../../src/desktop/providers.js"

describe("providerFor", () => {
  it("matches an empty base URL to the default provider", () => {
    expect(providerFor("").id).toBe("deepseek")
  })

  it("matches a known base URL, ignoring a trailing slash", () => {
    expect(providerFor("https://api.openai.com/v1/").id).toBe("openai")
  })

  it("falls back to custom for an unknown base URL", () => {
    expect(providerFor("https://example.test/v1").id).toBe("custom")
  })

  it("keeps every preset id unique", () => {
    expect(new Set(PROVIDERS.map(p => p.id)).size).toBe(PROVIDERS.length)
  })
})

describe("parseModelsResponse", () => {
  it("reads the OpenAI data shape", () => {
    expect(parseModelsResponse({ data: [{ id: "deepseek-chat" }, { id: "deepseek-reasoner" }] }))
      .toEqual(["deepseek-chat", "deepseek-reasoner"])
  })

  it("reads a bare array of ids", () => {
    expect(parseModelsResponse(["b", "a"])).toEqual(["a", "b"])
  })

  it("reads a models key", () => {
    expect(parseModelsResponse({ models: [{ id: "x" }] })).toEqual(["x"])
  })

  it("drops blanks and duplicates", () => {
    expect(parseModelsResponse({ data: [{ id: "a" }, { id: "a" }, { id: " " }] })).toEqual(["a"])
  })

  it("returns nothing for an unexpected body", () => {
    expect(parseModelsResponse({ error: "nope" })).toEqual([])
    expect(parseModelsResponse(null)).toEqual([])
  })
})

describe("listModels", () => {
  it("requests the models endpoint with the key", async () => {
    const seen: Array<{ url: string; init?: RequestInit | undefined }> = []
    const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
      seen.push({ url, init })
      return new Response(JSON.stringify({ data: [{ id: "m1" }] }), { status: 200 })
    }
    const result = await listModels({ baseUrl: "https://api.test/v1", apiKey: "sk-1", fetchImpl: fetchImpl as unknown as typeof fetch })
    expect(result).toEqual({ ok: true, models: ["m1"] })
    expect(seen[0]?.url).toBe("https://api.test/v1/models")
    expect((seen[0]?.init?.headers as Record<string, string>).Authorization).toBe("Bearer sk-1")
  })

  it("uses the default endpoint when no base URL is set", async () => {
    const urls: string[] = []
    const fetchImpl = async (url: string): Promise<Response> => {
      urls.push(url)
      return new Response(JSON.stringify({ data: [{ id: "m" }] }), { status: 200 })
    }
    await listModels({ baseUrl: "", apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch })
    expect(urls[0]).toBe(`${DEFAULT_LIST_URL}/models`)
  })

  it("reports an HTTP failure instead of throwing", async () => {
    const fetchImpl = vi.fn(async () => new Response("no", { status: 401 }))
    const result = await listModels({ baseUrl: "https://api.test", apiKey: "bad", fetchImpl: fetchImpl as unknown as typeof fetch })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain("401")
  })

  it("reports a network failure instead of throwing", async () => {
    const fetchImpl = vi.fn(async () => { throw new Error("offline") })
    const result = await listModels({ baseUrl: "https://api.test", apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain("offline")
  })
})
