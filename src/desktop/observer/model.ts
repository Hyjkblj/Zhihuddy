import type { Rect } from "../placement.js"

// 设计借鉴自 screenpipe — AI that knows everything you have seen, said, or heard
// https://screenpipe.com
//
// The shapes mirror screenpipe's accessibility model (crates/screenpipe-a11y/src/events.rs).
// Only the design is borrowed: the Rust/COM implementation does not translate to TypeScript.

export interface ElementBounds {
  x: number
  y: number
  width: number
  height: number
}

/** One node of a Windows UI Automation tree. */
export interface AccessibilityNode {
  /** UIA control type, e.g. "Button", "Edit", "Document". */
  controlType: string
  name?: string
  value?: string
  automationId?: string
  bounds?: ElementBounds
  children?: AccessibilityNode[]
}

export type TruncationReason = "nodes" | "deadline" | "depth"

/** A captured tree plus the reason it stopped growing, when it did. */
export interface WindowTreeSnapshot {
  windowTitle: string
  processName: string
  root: AccessibilityNode
  truncated: boolean
  truncationReason?: TruncationReason
  nodeCount: number
}

/** The foreground window, read without touching UI Automation. */
export interface ForegroundInfo {
  hwnd: string
  title: string
  pid: number
  process: string
  /** Window rectangle in physical pixels; absent when the read failed. */
  rect?: Rect
}

/** The focused control, when a tree walk is not worth its cost. */
export interface FocusedElement {
  controlType: string
  name?: string
  value?: string
  automationId?: string
}
