import zlib from 'node:zlib';

export const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);

/** Split a concatenated (append-only, multi-frame) zstd stream into frames. */
export function splitFrames(buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const marks = [];
  for (let i = 0; i + 4 <= b.length; i += 1) {
    if (b[i] === 0x28 && b[i + 1] === 0xb5 && b[i + 2] === 0x2f && b[i + 3] === 0xfd) marks.push(i);
  }
  if (!marks.length) return [];
  const frames = [];
  for (let i = 0; i < marks.length; i += 1) {
    frames.push(b.subarray(marks[i], i + 1 < marks.length ? marks[i + 1] : b.length));
  }
  return frames;
}

function readLE(buf, off, size) {
  let v = 0;
  for (let i = 0; i < size; i += 1) v += buf[off + i] * 2 ** (8 * i);
  return v;
}

/**
 * Pure-JS decoder for Raw / RLE block frames (no FSE/Huffman needed).
 * Enough for append-only session logs written as one small frame per append,
 * and fully dependency-free on Node 20 where node:zlib has no zstd API.
 * Compressed blocks are reported undecodable -> caller fails closed.
 */
export function decodeFramePure(frame) {
  const b = Buffer.isBuffer(frame) ? frame : Buffer.from(frame);
  if (b.length < 6 || !b.subarray(0, 4).equals(ZSTD_MAGIC)) return { ok: false, text: null, reason: 'bad-magic' };
  const fhd = b[4];
  const fcsFlag = fhd >> 6;
  const singleSegment = (fhd >> 5) & 1;
  const checksum = (fhd >> 2) & 1;
  const dictFlag = fhd & 3;
  let off = 5;
  if (!singleSegment) off += 1; // Window_Descriptor
  off += [0, 1, 2, 4][dictFlag];
  const fcsSize = fcsFlag === 0 ? (singleSegment ? 1 : 0) : [0, 2, 4, 8][fcsFlag];
  off += fcsSize;
  const chunks = [];
  let last = false;
  let guard = 0;
  while (!last && guard < 100000) {
    guard += 1;
    if (off + 3 > b.length) return { ok: false, text: null, reason: 'truncated-block-header' };
    const h = readLE(b, off, 3);
    off += 3;
    last = h & 1;
    const type = (h >> 1) & 3;
    const size = h >> 3;
    if (type === 0) {
      if (off + size > b.length) return { ok: false, text: null, reason: 'truncated-raw-block' };
      chunks.push(b.subarray(off, off + size));
      off += size;
    } else if (type === 1) {
      if (off + 1 > b.length) return { ok: false, text: null, reason: 'truncated-rle-block' };
      chunks.push(Buffer.alloc(size, b[off]));
      off += 1;
    } else {
      return { ok: false, text: null, reason: 'compressed-block-needs-native' };
    }
  }
  if (checksum) off += 4;
  return { ok: true, text: Buffer.concat(chunks).toString('utf8') };
}

/** Decode one frame: native zstd first, pure-JS raw/RLE fallback. */
export function decodeFrame(frame, caps = {}) {
  if (caps.hasNativeZstd && typeof zlib.zstdDecompressSync === 'function') {
    try {
      return { ok: true, text: zlib.zstdDecompressSync(Buffer.from(frame)).toString('utf8') };
    } catch { /* fall through */ }
  }
  return decodeFramePure(frame);
}

/**
 * Decode an append-only multi-frame zstd (or plain text) session log.
 * Undecodable frames are counted and reported so the caller can fail closed
 * (treat related paths as active/protected) instead of guessing.
 */
export function decodeConcat(buf, caps = {}) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const frames = splitFrames(b);
  if (!frames.length) {
    // plain text / jsonl log
    return { text: b.toString('utf8'), frames: [], undecodable: 0 };
  }
  const parts = [];
  const detail = [];
  let undecodable = 0;
  for (const f of frames) {
    const r = decodeFrame(f, caps);
    if (r.ok) { parts.push(r.text); detail.push({ ok: true }); }
    else { undecodable += 1; detail.push({ ok: false, reason: r.reason }); }
  }
  return { text: parts.join(''), frames: detail, undecodable };
}

/**
 * Encode text as a valid zstd frame with a single Raw block.
 * Used by the test harness to build real append-only multi-frame zstd logs.
 */
export function encodeRawFrame(text) {
  const content = Buffer.from(String(text), 'utf8');
  const size = content.length;
  let fcsFlag;
  let fcsBytes;
  if (size < 256) { fcsFlag = 0; fcsBytes = Buffer.from([size]); }
  else { const v = size - 256; fcsFlag = 1; fcsBytes = Buffer.alloc(2); fcsBytes.writeUInt16LE(v); }
  const fhd = (fcsFlag << 6) | (1 << 5); // single segment, no checksum, no dict
  const blockHeader = Buffer.alloc(3);
  const h = (size << 3) | (0 << 1) | 1; // raw block, last block
  blockHeader[0] = h & 0xff;
  blockHeader[1] = (h >> 8) & 0xff;
  blockHeader[2] = (h >> 16) & 0xff;
  return Buffer.concat([ZSTD_MAGIC, Buffer.from([fhd]), fcsBytes, blockHeader, content]);
}

export function encodeMultiFrame(lines) {
  return Buffer.concat(lines.map(encodeRawFrame));
}
