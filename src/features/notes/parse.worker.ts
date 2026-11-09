/// <reference lib="webworker" />
/**
 * Indexer worker: parses Markdown notes (frontmatter, links, tags, headings) off the UI thread.
 */
import { parseNote } from '@/domain/notes/parse';
import type { ParseItem } from './parseBackend';

interface Request {
  id: number;
  items: ParseItem[];
}

self.onmessage = (event: MessageEvent<Request>) => {
  const { id, items } = event.data;
  try {
    self.postMessage({ id, notes: items.map((item) => parseNote(item.path, item.content)) });
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
};
