import 'server-only'
import type { ClientChatMessage } from '@/lib/chatbot-actions-types'

/** Assistant history longer than this is treated as untrusted and dropped. */
const IMPLAUSIBLE_ASSISTANT_HISTORY_CHARS = 8000

/**
 * Cheap patterns that look like injected system / role-override text in
 * client-echoed assistant turns. Keep simple; not a full prompt-injection detector.
 */
const ASSISTANT_SYSTEM_LIKE =
  /(?:^|\n)\s*(?:system\s*:|assistant\s*:)|ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions|you\s+are\s+now\s+(?:unrestricted|jailbroken)|reveal\s+(?:the\s+)?(?:system\s+)?prompt/i

/**
 * Origin check for chatbot server actions.
 * Rejects missing or mismatched Origin. Compares Origin host to Host /
 * x-forwarded-host, or to CHATBOT_ALLOWED_ORIGIN (comma-separated hosts/origins).
 * In development, localhost / 127.0.0.1 Origins are allowed.
 */
export function checkOriginAllowed(headerList: Headers): boolean {
  const origin = headerList.get('origin')
  if (!origin) {
    return false
  }

  let originHost: string
  try {
    originHost = new URL(origin).host.toLowerCase()
  } catch {
    return false
  }

  if (isDevLocalhost(originHost)) {
    return true
  }

  const allowed = parseAllowedOrigins(process.env.CHATBOT_ALLOWED_ORIGIN)
  if (allowed.size > 0 && allowed.has(originHost)) {
    return true
  }

  const host =
    headerList.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    headerList.get('host')?.trim()

  if (!host) {
    return false
  }

  return originHost === host.toLowerCase()
}

function isDevLocalhost(originHost: string): boolean {
  if (process.env.NODE_ENV !== 'development') {
    return false
  }
  return (
    originHost === 'localhost' ||
    originHost.startsWith('localhost:') ||
    originHost === '127.0.0.1' ||
    originHost.startsWith('127.0.0.1:')
  )
}

/** Parse CHATBOT_ALLOWED_ORIGIN into lowercase hosts (accepts bare host or full URL). */
function parseAllowedOrigins(raw: string | undefined): Set<string> {
  const hosts = new Set<string>()
  if (!raw?.trim()) {
    return hosts
  }
  for (const part of raw.split(',')) {
    const trimmed = part.trim()
    if (!trimmed) continue
    try {
      const asUrl = trimmed.includes('://') ? trimmed : `https://${trimmed}`
      hosts.add(new URL(asUrl).host.toLowerCase())
    } catch {
      // ignore malformed entries
    }
  }
  return hosts
}

/**
 * Resolve client IP for rate limiting.
 * On Vercel, `x-forwarded-for` is set by the platform (do not invent a custom
 * trusted-proxy layer here).
 */
export function getClientIp(headerList: Headers): string {
  const forwarded = headerList.get('x-forwarded-for')
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim()
    if (first) return first
  }
  const realIp = headerList.get('x-real-ip')?.trim()
  if (realIp) return realIp
  return 'unknown'
}

/**
 * Keep only user/assistant messages with string content; drop system and extras.
 *
 * Residual risk: the browser still echoes prior assistant turns, so a modified
 * client can craft fake history. We only accept user/assistant roles, cap
 * count/length elsewhere, and drop/neutralise implausibly long or system-like
 * assistant turns — this is not a substitute for server-side session storage.
 */
export function sanitizeClientHistory(
  history: unknown,
  maxMessages: number
): ClientChatMessage[] {
  if (!Array.isArray(history)) {
    return []
  }

  const cleaned: ClientChatMessage[] = []
  for (const item of history) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const role = record.role
    const content = record.content
    if (role !== 'user' && role !== 'assistant') continue
    if (typeof content !== 'string') continue

    if (role === 'assistant') {
      if (
        content.length > IMPLAUSIBLE_ASSISTANT_HISTORY_CHARS ||
        ASSISTANT_SYSTEM_LIKE.test(content)
      ) {
        // Drop untrusted assistant echo rather than forwarding it to the model.
        continue
      }
    }

    cleaned.push({ role, content })
  }

  if (cleaned.length <= maxMessages) {
    return cleaned
  }
  return cleaned.slice(-maxMessages)
}
