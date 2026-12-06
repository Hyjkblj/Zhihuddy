import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { join, sep } from "node:path"
import type { FocusedElement } from "../model.js"

/**
 * Parses the bridge stdout. The bridge prints one JSON line; PowerShell may
 * emit warnings before it, so the last non-empty line wins.
 */
export function parseBridgeOutput(stdout: string): FocusedElement | null {
  const lines = stdout.split(/\r?\n/).map(line => line.trim()).filter(line => line.length > 0)
  const last = lines[lines.length - 1]
  if (last === undefined) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(last)
  } catch {
    return null
  }
  if (typeof parsed !== "object" || parsed === null) return null

  const record = parsed as Record<string, unknown>
  if (record.ok !== true) return null
  const controlType = text(record.controlType)
  if (controlType === undefined) return null

  const element: FocusedElement = { controlType }
  const name = text(record.name)
  if (name !== undefined) element.name = name
  const value = text(record.value)
  if (value !== undefined) element.value = value
  const automationId = text(record.automationId)
  if (automationId !== undefined) element.automationId = automationId
  return element
}

/**
 * The bridge is a script, so it must exist as a real file. Packaged builds keep
 * app code inside app.asar, which PowerShell cannot open; electron-builder also
 * writes an unpacked copy beside the archive, so prefer that one.
 */
export function resolveBridgePath(dir: string = __dirname): string {
  const direct = join(dir, "bridge.ps1")
  const unpacked = direct.replace(`${sep}app.asar${sep}`, `${sep}app.asar.unpacked${sep}`)
  return unpacked !== direct && existsSync(unpacked) ? unpacked : direct
}

export interface FocusedElementOptions {
  bridgePath?: string
  timeoutMs?: number
}

/**
 * Reads the focused UIA element through a PowerShell bridge. Returns null off
 * Windows, on timeout, and on any bridge failure: the observer is optional and
 * must never propagate an error into the caller.
 */
export function getFocusedElement(options: FocusedElementOptions = {}): Promise<FocusedElement | null> {
  if (process.platform !== "win32") return Promise.resolve(null)
  const bridgePath = options.bridgePath ?? resolveBridgePath()

  return new Promise(resolve => {
    execFile(
      "powershell",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", bridgePath],
      { timeout: options.timeoutMs ?? 1200, windowsHide: true },
      (error, stdout) => {
        if (error) { resolve(null); return }
        resolve(parseBridgeOutput(stdout))
      },
    )
  })
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined
}
