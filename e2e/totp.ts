import { createHmac } from 'node:crypto'

const STEP_MS = 30_000
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const currentStep = () => Math.floor(Date.now() / STEP_MS)

function decodeBase32(text: string): Buffer {
  const bits = [...text].map((c) => BASE32.indexOf(c).toString(2).padStart(5, '0')).join('')
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)))
}

/** RFC 6238 code (SHA-1, 6 digits, 30 seconds), written from the RFC rather than shared with the app. */
function totp(secret: string, step: number): string {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const digest = createHmac('sha1', decodeBase32(secret)).update(counter).digest()
  const number = digest.readUInt32BE(digest[19]! & 15) & 0x7fffffff
  return String(number % 1_000_000).padStart(6, '0')
}

/**
 * A stand-in for an authenticator app. The backend accepts each 30-second code once, and tolerates one
 * step of clock drift either way, so three codes can be used in a row before this has to wait.
 */
export class Authenticator {
  private lastStep = 0
  private readonly secret: string

  constructor(secret: string) {
    this.secret = secret
  }

  /** A valid code that has not been used yet. */
  async code(): Promise<string> {
    const step = Math.max(currentStep() - 1, this.lastStep + 1)
    while (step > currentStep() + 1) await new Promise((resolve) => setTimeout(resolve, 250))
    this.lastStep = step
    return totp(this.secret, step)
  }

  /** A well-formed code that is wrong now and will stay wrong for the next minutes. */
  wrongCode(): string {
    const now = currentStep()
    const valid = new Set(Array.from({ length: 12 }, (_, i) => totp(this.secret, now - 2 + i)))
    let candidate = 0
    while (valid.has(String(candidate).padStart(6, '0'))) candidate += 1
    return String(candidate).padStart(6, '0')
  }
}
