import { parsePhoneNumberFromString } from 'libphonenumber-js'

// Country-calling-code parsing is genuinely ambiguous without a real
// metadata table (+1 covers the US, Canada, and a dozen Caribbean nations;
// +7 is shared by Russia and Kazakhstan; some codes need longest-prefix
// matching against others) - libphonenumber-js carries Google's own
// metadata for this instead of a hand-rolled, inevitably-wrong lookup.
const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })

// Shared by both functions below: strips a phone down to bare digits (no
// leading '+' - see whatsappRoutes.js, message.from arrives that way from
// Meta's webhook) and parses it, swallowing any error from a shape
// libphonenumber-js can't make sense of. `parsed` is undefined in that case
// or when `digits` is empty - callers fall back to their own default then.
function parsePhone(phone) {
  const digits = (phone || '').replace(/\D/g, '')
  if (!digits) return { digits, parsed: undefined }
  try {
    return { digits, parsed: parsePhoneNumberFromString(`+${digits}`) }
  } catch {
    return { digits, parsed: undefined }
  }
}

// Returns { code: '', name: '', nationalNumber: '' } across the board if the
// number's shape doesn't resolve to a single country (some calling codes,
// like +1, need the full subscriber number to disambiguate further; even
// then a few remain inherently ambiguous) - nationalNumber is the number
// with its country's calling code stripped off (e.g. "8977533143" for an
// Indian number, "97661435" for a Singapore one), for display next to a
// separate country column rather than folding the two together.
export function countryForPhone(phone) {
  const { digits, parsed } = parsePhone(phone)
  if (!parsed?.country) return { code: '', name: '', nationalNumber: digits }
  return { code: parsed.country, name: regionNames.of(parsed.country) || parsed.country, nationalNumber: parsed.nationalNumber }
}

// Validates and normalizes a lead's phone into the digit string WhatsApp's
// API expects (E.164 without the leading '+'), using the same metadata as
// countryForPhone - rather than just trusting the stored digits are already
// well-formed. Falls back to a lenient length check (not a hard rejection)
// when libphonenumber can't confirm validity, since Meta's own webhook
// value is normally trustworthy even for a numbering plan this metadata
// hasn't caught up with yet - this is a correctness upgrade, not a new gate
// that could block a real, already-working send.
export function leadPhoneToWhatsAppNumber(phone) {
  const { digits, parsed } = parsePhone(phone)
  if (parsed?.isValid()) return parsed.number.slice(1)
  return digits.length >= 8 && digits.length <= 15 ? digits : ''
}
