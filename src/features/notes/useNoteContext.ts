import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { isAttachmentTarget } from '@/domain/notes/links';
import { parseHeadings } from '@/domain/notes/parse';
import { isWebUrl } from '@/domain/notes/obsidian';
import { stripMd } from '@/domain/notes/paths';
import { notesActions, openExternalUrl } from './actions';
import type { NoteContext } from './cm/context';
import { useTagList } from './hooks';
import { getVaultRuntime } from './runtime';
import { useNotesUi } from './store';

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  avif: 'image/avif',
};

function stamp(date: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${String(date.getFullYear())}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

/**
 * The editor's view of the vault for one note: link resolution, completion data, images and
 * navigation. Built once per note (and read-only flag); everything inside reads the live index.
 */
export function useNoteContext(path: string, readOnly: boolean): NoteContext {
  const { t } = useTranslation('notes');
  const tags = useTagList();
  const tagsRef = useRef<string[]>([]);
  useEffect(() => {
    tagsRef.current = tags.map((item) => item.tag);
  }, [tags]);
  const urls = useRef(new Map<string, string>());

  // Object URLs of embedded images are released when the note is closed.
  useEffect(() => {
    const cache = urls.current;
    return () => {
      for (const url of cache.values()) URL.revokeObjectURL(url);
      cache.clear();
    };
  }, [path]);

  return useMemo<NoteContext>(
    () => ({
      path,
      readOnly,
      resolveLink: (target) => {
        if (isAttachmentTarget(target)) return 'exists';
        const { index } = getVaultRuntime();
        return index.resolver().resolve({ target, markdownStyle: false }, path)
          ? 'exists'
          : 'missing';
      },
      linkTargets: () => getVaultRuntime().notes.linkTargets(),
      headingsFor: async (target) => {
        const { index, notes } = getVaultRuntime();
        const record =
          target.trim() === ''
            ? index.recordByPath(path)
            : (() => {
                const hit = index.resolver().resolve({ target, markdownStyle: false }, path);
                return hit ? index.recordById(hit.id) : undefined;
              })();
        if (!record) return [];
        const buffer = useNotesUi.getState().buffers[record.path];
        const text =
          buffer?.text ??
          (await notes
            .readNote(record.path)
            .then((n) => n.content)
            .catch(() => ''));
        return parseHeadings(text).map((heading) => heading.text);
      },
      tags: () => tagsRef.current,
      openLink: (target, heading) => {
        if (isWebUrl(target)) {
          void openExternalUrl(target);
          return;
        }
        const { index } = getVaultRuntime();
        const clean = stripMd(target.trim());
        const hit =
          clean === ''
            ? index.recordByPath(path)
            : index.resolver().resolve({ target: clean, markdownStyle: false }, path);
        const record = hit ? index.recordById(hit.id) : undefined;
        if (record) {
          void notesActions.open(record.path).then(() => {
            if (heading) useNotesUi.getState().requestJump(record.path, heading);
          });
        } else if (clean !== '') {
          void notesActions.followMissing(clean);
        }
      },
      loadImage: async (name) => {
        const cached = urls.current.get(name);
        if (cached) return cached;
        const found = await getVaultRuntime().notes.readAttachment(name, path);
        if (!found) return null;
        const ext = found.path.split('.').pop()?.toLowerCase() ?? '';
        const url = URL.createObjectURL(
          new Blob([found.bytes as BlobPart], { type: MIME[ext] ?? 'application/octet-stream' }),
        );
        urls.current.set(name, url);
        return url;
      },
      saveImage: async (file) => {
        const ext =
          /\.[A-Za-z0-9]{1,8}$/.exec(file.name)?.[0] ?? `.${file.type.split('/')[1] ?? 'png'}`;
        const generic = /^image\.[a-z]+$/i.test(file.name) || file.name.trim() === '';
        const name = generic ? `${t('editor.pasted_image')} ${stamp(new Date())}${ext}` : file.name;
        const saved = await getVaultRuntime().notes.saveAttachment(
          name,
          new Uint8Array(await file.arrayBuffer()),
        );
        return saved.name;
      },
      kindLabel: (kind) => t(`kinds.${kind}`),
    }),
    [path, readOnly, t],
  );
}
