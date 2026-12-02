import { HumanMessage, type BaseMessage } from '@langchain/core/messages';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { ValidationError } from '../kernel/errors.js';

const maxImageBytes = 2 * 1024 * 1024;
export const maxImageUrlLength = 4 * Math.ceil(maxImageBytes / 3) + 32;
const pngHeader = Buffer.from('89504e470d0a1a0a', 'hex');

export function validateInputImages(images: unknown): asserts images is readonly string[] {
  if (!Array.isArray(images) || images.length > 3) throw new ValidationError('Attach up to three images per request.');
  for (const image of images) {
    if (typeof image !== 'string' || image.length > maxImageUrlLength) throw new ValidationError('Each image must be at most 2 MiB.');
    const comma = image.indexOf(',');
    const type = image.slice(0, comma);
    if (!['data:image/png;base64', 'data:image/jpeg;base64', 'data:image/webp;base64'].includes(type)) {
      throw new ValidationError('Use a PNG, JPEG or WebP image attachment.');
    }
    const encoded = image.slice(comma + 1);
    const bytes = Buffer.from(encoded, 'base64');
    if (bytes.length > maxImageBytes) throw new ValidationError('Each image must be at most 2 MiB.');
    if (!bytes.length || bytes.toString('base64') !== encoded) throw new ValidationError('The attachment has invalid base64 image data.');
    const matches = type === 'data:image/png;base64' ? bytes.subarray(0, 8).equals(pngHeader)
      : type === 'data:image/jpeg;base64' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
      : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
    if (!matches) throw new ValidationError('The image content does not match its declared file type.');
  }
}

/** One private attachment bundle per project; a fresh run replaces the preceding bundle under its lease. */
export function runImages(dataDir: string, threadId: string, runId: string) {
  const directory = path.join(dataDir, 'engine', 'input-images');
  const target = path.join(directory, threadId + '.json');
  let current: readonly string[] | undefined;
  return {
    async save(images: readonly string[]) {
      if (images.length) {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const temporary = target + '.' + runId;
        try {
          await writeFile(temporary, JSON.stringify({ runId, images }), { mode: 0o600 });
          await rename(temporary, target);
        } finally { await rm(temporary, { force: true }); }
      } else await rm(target, { force: true });
      current = images;
    },
    async read(): Promise<readonly string[]> {
      if (!current) {
        const bundle = JSON.parse(await readFile(target, 'utf8'));
        if (bundle.runId !== runId) throw new Error('Image attachments for this run are unavailable.');
        const images: unknown = bundle.images;
        validateInputImages(images);
        current = images;
      }
      return current;
    },
  };
}

/** Hydrate only the active request at the provider boundary. Durable conversation checkpoints retain text. */
export function withInputImages(history: BaseMessage[], objective: string, runId: string, images: readonly string[]) {
  if (!images.length) return history;
  const requestId = 'request:' + runId;
  const message = new HumanMessage({ id: requestId, content: [
    { type: 'text', text: objective },
    ...images.map(url => ({ type: 'image_url', image_url: { url } })),
  ] });
  if (history.some(item => item.id === requestId)) return history.map(item => item.id === requestId ? message : item);
  return [message, ...history];
}
