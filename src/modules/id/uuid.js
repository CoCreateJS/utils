/********************************************************************************
 * Copyright (C) 2026 CoCreate and Contributors.
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published
 * by the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program. If not, see <https://www.gnu.org/licenses/>.
 *
 ********************************************************************************/

const isBrowser = typeof window !== 'undefined' && typeof window.document !== 'undefined';
const hexByte = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, "0"));

/**
 * Generates a compact UUID Version 7 (Universally Unique Identifier) using RFC 9562 bit layout.
 * 
 * UUIDv7 stores the Unix timestamp in its most significant 48 bits, so compact
 * UUID strings sort chronologically at millisecond resolution.
 *
 * @returns {string} A compact 32-character lowercase hexadecimal UUIDv7 without dashes.
 * 
 * @example
 * // Returns compact UUIDv7: "0194f6c07c007abc8def0123456789ab"
 * uuid(); 
 * 
 */
export function uuid() {
    // UUIDv7: 48-bit Unix timestamp, version 7, and 74 random bits.
    const bytes = new Uint8Array(16);
    const cryptoObj = isBrowser ? (window.crypto || window.msCrypto) : globalThis.crypto;
    
    if (cryptoObj && cryptoObj.getRandomValues) {
        cryptoObj.getRandomValues(bytes);
    } else {
        // Fallback for environments without a Web Crypto API.
        for (let i = 0; i < bytes.length; i++) {
            bytes[i] = Math.floor(Math.random() * 256);
        }
    }

    let timestamp = Date.now();
    for (let i = 5; i >= 0; i--) {
        bytes[i] = timestamp & 0xff;
        timestamp = Math.floor(timestamp / 256);
    }

    bytes[6] = (bytes[6] & 0x0f) | 0x70;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;

    return hexByte[bytes[0]] + hexByte[bytes[1]] + hexByte[bytes[2]] + hexByte[bytes[3]] +
        hexByte[bytes[4]] + hexByte[bytes[5]] +
        hexByte[bytes[6]] + hexByte[bytes[7]] +
        hexByte[bytes[8]] + hexByte[bytes[9]] +
        hexByte[bytes[10]] + hexByte[bytes[11]] + hexByte[bytes[12]] +
        hexByte[bytes[13]] + hexByte[bytes[14]] + hexByte[bytes[15]];
}

/**
 * Extracts the UTC Unix timestamp from a UUIDv7.
 *
 * Accepts the standard dashed form or its 32-character dashless form.
 *
 * @param {string} value - A UUIDv7 string.
 * @returns {number} The Unix timestamp in milliseconds.
 * @throws {TypeError} If value is not a valid UUIDv7 string.
 */
function decodeUuid(value) {
    const dashed = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const dashless = /^[0-9a-f]{32}$/i;
    if (typeof value !== "string" || (!dashed.test(value) && !dashless.test(value))) {
        throw new TypeError("A dashed or dashless UUIDv7 is required.");
    }

    const hex = value.replaceAll("-", "");
    if (hex[12].toLowerCase() !== "7" || !/[89ab]/i.test(hex[16])) {
        throw new TypeError("A valid UUIDv7 is required.");
    }
    return Number.parseInt(hex.slice(0, 12), 16);
}

/** Decode a UUIDv7 to its Unix timestamp in milliseconds. */
uuid.decode = decodeUuid;

/**
 * Generates a random hexadecimal unique identifier.
 *
 * @param {number} [length=8] - The desired identifier length (maximum 36).
 * @returns {string} A random hexadecimal identifier without dashes.
 */
export function uid(length = 8) {
    const targetLength = Math.max(0, Math.min(Math.floor(Number(length) || 0), 36));
    const bytes = new Uint8Array(Math.ceil(targetLength / 2));
    const cryptoObj = isBrowser ? (window.crypto || window.msCrypto) : globalThis.crypto;

    if (cryptoObj && cryptoObj.getRandomValues) {
        cryptoObj.getRandomValues(bytes);
    } else {
        for (let i = 0; i < bytes.length; i++) {
            bytes[i] = Math.floor(Math.random() * 256);
        }
    }

    return Array.from(bytes, byte => byte.toString(16).padStart(2, "0"))
        .join("")
        .substring(0, targetLength);
}

export default uuid;
