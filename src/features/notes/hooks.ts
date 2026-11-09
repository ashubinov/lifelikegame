/**
 * Query hooks for the notes index. Everything comes from the in-memory index or the `notes`
 * tables; events on the bus make the `['notes', …]` queries stale (see `queryInvalidation.ts`).
 */
import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useNavigate } from '@tanstack/react-router';
import type { BacklinkRow, NoteRecord, SearchHit } from '@/db/repositories/notesRepo';
import type { GraphData, GraphOptions } from '@/domain/notes/graph';
import { parseHeadings, type Heading } from '@/domain/notes/parse';
import type { VaultEntry } from '@/domain/notes/tree';
import { useSetting } from '../settings/hooks';
import { notesActions } from './actions';
import { getVaultRuntime, useVaultStatus } from './runtime';
import type { UnlinkedMention } from './service';

export const NOTES_KEY = 'notes';

export interface TreeData {
  entries: readonly VaultEntry[];
  createdAt: ReadonlyMap<string, string>;
  appFolder: string;
}

/** The vault listing for the file tree. */
export function useVaultTree(): TreeData | undefined {
  const ready = useVaultStatus((s) => s.state);
  const { data } = useQuery({
    queryKey: [NOTES_KEY, 'tree', ready],
    queryFn: (): TreeData => {
      const { index } = getVaultRuntime();
      return {
        entries: [...index.entries()],
        createdAt: new Map(index.allRecords().map((r) => [r.path, r.createdAt])),
        appFolder: index.appPrefix(),
      };
    },
    enabled: ready === 'ready' || ready === 'scanning',
  });
  return data;
}

export function useNoteSearch(query: string): SearchHit[] {
  const trimmed = query.trim();
  const { data } = useQuery({
    queryKey: [NOTES_KEY, 'search', trimmed],
    queryFn: () => getVaultRuntime().notes.search(trimmed, 40),
    enabled: trimmed.length > 0,
  });
  return trimmed.length > 0 ? (data ?? []) : [];
}

export function useBacklinks(path: string | null): BacklinkRow[] {
  const { data } = useQuery({
    queryKey: [NOTES_KEY, 'backlinks', path],
    queryFn: () => getVaultRuntime().notes.backlinks(path ?? ''),
    enabled: path !== null,
  });
  return path === null ? [] : (data ?? []);
}

export function useUnlinkedMentions(path: string | null): UnlinkedMention[] {
  const { data } = useQuery({
    queryKey: [NOTES_KEY, 'unlinked', path],
    queryFn: () => getVaultRuntime().notes.unlinkedMentions(path ?? ''),
    enabled: path !== null,
  });
  return path === null ? [] : (data ?? []);
}

export interface LinkedEntity {
  type: 'goal' | 'skill' | 'skill_tree';
  id: string;
  title: string;
  notePath: string | null;
}

/** Goals and skills a note mentions (and the entity a mirror note stands for). */
export function useLinkedEntities(path: string | null): LinkedEntity[] {
  const { data } = useQuery({
    queryKey: [NOTES_KEY, 'entities', path],
    queryFn: async (): Promise<LinkedEntity[]> => {
      const rt = getVaultRuntime();
      const record = rt.index.recordByPath(path ?? '');
      if (!record) return [];
      const { getRepos } = await import('@/db/instance');
      const repos = getRepos();
      const out: LinkedEntity[] = [];
      const add = async (type: string, id: string): Promise<void> => {
        if (type === 'goal') {
          const goal = await repos.goals.get(id);
          if (goal?.deletedAt === null)
            out.push({ type: 'goal', id, title: goal.title, notePath: goal.notePath });
        } else if (type === 'skill') {
          const skill = await repos.skills.getSkill(id);
          if (skill?.deletedAt === null)
            out.push({ type: 'skill', id, title: skill.name, notePath: skill.notePath });
        }
      };
      if (record.kind === 'entity_mirror' && record.entityType && record.entityId) {
        await add(record.entityType, record.entityId);
      }
      for (const mention of await repos.notes.mentionsOf(record.id))
        await add(mention.type, mention.id);
      return out;
    },
    enabled: path !== null,
  });
  return path === null ? [] : (data ?? []);
}

/** Notes that mention a goal / skill (for the "Упоминания в заметках" block on its page). */
export function useEntityMentions(type: 'goal' | 'skill', id: string): NoteRecord[] {
  const { data } = useQuery({
    queryKey: [NOTES_KEY, 'mentions', type, id],
    queryFn: async () => {
      const { getRepos } = await import('@/db/instance');
      return getRepos().notes.notesMentioning(type, id);
    },
  });
  return data ?? [];
}

export function useTagList(): { tag: string; count: number }[] {
  const { data } = useQuery({
    queryKey: [NOTES_KEY, 'tags'],
    queryFn: () => getVaultRuntime().notes.tags(),
  });
  return data ?? [];
}

export function useGraphData(options: Omit<GraphOptions, 'appFolder'>): GraphData | undefined {
  const state = useVaultStatus((s) => s.state);
  const { data } = useQuery({
    queryKey: [NOTES_KEY, 'graph', state, options],
    queryFn: () => getVaultRuntime().notes.graph(options),
    enabled: state === 'ready',
    placeholderData: (previous) => previous,
  });
  return data;
}

export function useHeadings(text: string): Heading[] {
  return parseHeadings(text);
}

/** Opens a note in the editor, going to the Notes page first. */
export function useOpenNote(): (path: string) => void {
  const navigate = useNavigate();
  return useCallback(
    (path: string) => {
      void navigate({ to: '/notes' }).then(() => notesActions.open(path));
    },
    [navigate],
  );
}

/** Whether notes outside the app folder are shown in the tree. */
export function useTreeScope(): 'app' | 'vault' {
  return useSetting('notes.tree_scope');
}
