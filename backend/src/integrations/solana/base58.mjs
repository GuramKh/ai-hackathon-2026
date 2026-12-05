/**
 * Zero-dependency Base58 encoding/decoding and Solana public key validation.
 * Uses the standard Bitcoin/Solana Base58 alphabet.
 */

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const ALPHABET_MAP = new Map(ALPHABET.split('').map((ch, idx) => [ch, idx]));

/**
 * Encode a Uint8Array or Buffer to a Base58 string.
 * @param {Uint8Array|Buffer} input
 * @returns {string}
 */
export function encodeBase58(input) {
  if (!(input instanceof Uint8Array)) {
    throw new TypeError('encodeBase58 expects a Uint8Array or Buffer.');
  }
  if (input.length === 0) return '';

  const digits = [0];
  for (let i = 0; i < input.length; i++) {
    let carry = input[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }

  let leadingZeros = 0;
  for (let i = 0; i < input.length && input[i] === 0; i++) {
    leadingZeros++;
  }

  let out = '1'.repeat(leadingZeros);
  if (leadingZeros === input.length) return out;
  for (let i = digits.length - 1; i >= 0; i--) {
    out += ALPHABET[digits[i]];
  }
  return out;
}

/**
 * Decode a Base58 string into a Uint8Array.
 * @param {string} str
 * @returns {Uint8Array}
 */
export function decodeBase58(str) {
  if (typeof str !== 'string' || str.length === 0) {
    throw new Error('Base58 string must be a non-empty string.');
  }

  const bytes = [0];
  for (let i = 0; i < str.length; i++) {
    const val = ALPHABET_MAP.get(str[i]);
    if (val === undefined) {
      throw new Error(`Invalid Base58 character "${str[i]}" at index ${i}.`);
    }
    let carry = val;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }

  let leadingOnes = 0;
  for (let i = 0; i < str.length && str[i] === '1'; i++) {
    leadingOnes++;
  }

  const reversed = bytes.reverse();
  const trimmed = reversed.length === 1 && reversed[0] === 0 && leadingOnes > 0 ? [] : reversed;
  const result = new Uint8Array(leadingOnes + trimmed.length);
  result.set(trimmed, leadingOnes);
  return result;
}

/**
 * Validate whether a string is a valid 32-byte Base58 Solana public key / address.
 * @param {unknown} address
 * @returns {boolean}
 */
export function isValidSolanaAddress(address) {
  if (typeof address !== 'string') return false;
  const trimmed = address.trim();
  if (trimmed.length < 32 || trimmed.length > 44) return false;
  try {
    const decoded = decodeBase58(trimmed);
    return decoded.length === 32;
  } catch {
    return false;
  }
}
