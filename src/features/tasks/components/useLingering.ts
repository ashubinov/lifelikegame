import { useEffect, useRef, useState } from 'react';
import type { TaskNode } from '@/domain/tasks/types';

/** How long a just-finished task stays where it was, so its completion animation is visible. */
export const LINGER_MS = 700;

interface Lingering {
  node: TaskNode;
  index: number;
}

/**
 * Keeps a task that was just completed in its old position for a moment.
 *
 * When a task is checked off, the data layer moves it to "Done today" at once; the row would
 * vanish before the tick and the XP float could be seen. This hook notices a task that left
 * `section` and arrived in `finished` in the same update, and re-inserts its finished version
 * at the previous index for `LINGER_MS`.
 *
 * @param section the open tasks of one section, in display order
 * @param finished tasks finished today — it must update together with `section`
 */
export function useLingering(
  section: readonly TaskNode[],
  finished: readonly TaskNode[],
): readonly TaskNode[] {
  const [previous, setPrevious] = useState(section);
  const [lingering, setLingering] = useState<readonly Lingering[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  // Derived state: compare with the previous render's section while rendering (React re-renders
  // at once, before painting), so no effect has to call setState.
  if (section !== previous) {
    setPrevious(section);
    const stillThere = new Set(section.map((task) => task.id));
    const additions: Lingering[] = [];
    previous.forEach((task, index) => {
      if (stillThere.has(task.id)) return;
      const node = finished.find((candidate) => candidate.id === task.id);
      if (node) additions.push({ node, index });
    });
    if (additions.length > 0) setLingering((existing) => [...existing, ...additions]);
  }

  // Each lingering row removes itself after LINGER_MS.
  useEffect(() => {
    const scheduled = timers.current;
    for (const { node } of lingering) {
      if (scheduled.has(node.id)) continue;
      scheduled.set(
        node.id,
        setTimeout(() => {
          scheduled.delete(node.id);
          setLingering((list) => list.filter((entry) => entry.node.id !== node.id));
        }, LINGER_MS),
      );
    }
  }, [lingering]);

  useEffect(() => {
    const scheduled = timers.current;
    return () => {
      for (const timer of scheduled.values()) clearTimeout(timer);
      scheduled.clear();
    };
  }, []);

  if (lingering.length === 0) return section;
  const merged = [...section];
  // Insert from the highest index down so earlier insertions do not shift later ones.
  [...lingering]
    .sort((a, b) => b.index - a.index)
    .forEach(({ node, index }) => {
      if (!merged.some((task) => task.id === node.id)) {
        merged.splice(Math.min(index, merged.length), 0, node);
      }
    });
  return merged;
}
