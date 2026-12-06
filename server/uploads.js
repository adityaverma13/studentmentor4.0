import multer from 'multer';
import { bad } from './util.js';

const MB = 1024 * 1024;
const MAX_TOTAL = 18 * MB;

/** Files stay in memory, go to the AI for reading, and are never written to disk. */
export const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * MB, files: 5, fields: 10, fieldSize: 20_000 } });

function sniff(buf) {
  if (buf.subarray(0, 5).toString() === '%PDF-') return 'application/pdf';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  return null;
}

export function toBlocks(files = []) {
  if (files.reduce((n, f) => n + f.size, 0) > MAX_TOTAL) throw bad('Those files are too large together. Keep the total under 18 MB.');
  return files.map((file) => {
    const type = sniff(file.buffer);
    if (!type) throw bad('Only PDF, JPG and PNG files are supported.');
    if (type !== 'application/pdf' && file.size > 5 * MB) throw bad('Each photo must be under 5 MB. Try a smaller or compressed photo.');
    return {
      type: type === 'application/pdf' ? 'document' : 'image',
      source: { type: 'base64', media_type: type, data: file.buffer.toString('base64') },
    };
  });
}
