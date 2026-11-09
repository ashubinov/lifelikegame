import { ArrowDown, ArrowUp, Ellipsis, Pencil, Trash2 } from 'lucide-react';
import type { ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { IconButton } from '@/ui/IconButton';
import { MenuContent, MenuItem, MenuRoot, MenuTrigger } from '@/ui/DropdownMenu';
import { useFormatters } from '@/ui/useFormatters';
import { skillActions } from '../actions';
import type { TreeView } from '../load';
import { SkillIcon } from '../SkillIcon';
import { useSkillsUi } from '../store';

interface TreeListProps {
  trees: readonly TreeView[];
  selectedId: string | null;
  onSelect: (treeId: string) => void;
}

/** The left column: every tree with its progress and how many skills are mastered. */
export function TreeList({ trees, selectedId, onSelect }: TreeListProps): ReactElement {
  const { t } = useTranslation('skills');
  const f = useFormatters();
  const openTreeForm = useSkillsUi((state) => state.openTreeForm);
  const items = trees.map((view) => ({ id: view.tree.id, sortOrder: view.tree.sortOrder }));

  return (
    <nav aria-label={t('trees.aria')}>
      <ul className="space-y-1">
        {trees.map((view, index) => {
          const { tree, stats } = view;
          const selected = tree.id === selectedId;
          const percent = Math.round(stats.progress * 100);
          return (
            <li key={tree.id} className="group relative">
              <button
                type="button"
                aria-current={selected ? 'true' : undefined}
                onClick={() => {
                  onSelect(tree.id);
                }}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 pr-9 text-left transition-colors',
                  selected ? 'border-border bg-bg-active' : 'border-transparent hover:bg-bg-hover',
                )}
              >
                <SkillIcon name={tree.icon} color={tree.color} size={30} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] text-text">{tree.name}</span>
                  <span className="tabular block text-[11px] text-text-faint">
                    {t('trees.summary', {
                      mastered: stats.mastered,
                      total: stats.total,
                      percent: f.number(percent),
                    })}
                  </span>
                  <span
                    className="mt-1 block h-0.5 overflow-hidden rounded-full bg-border"
                    role="progressbar"
                    aria-label={t('trees.progress', { name: tree.name })}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                  >
                    <span
                      className="block h-full rounded-full bg-accent"
                      style={{ width: `${String(percent)}%` }}
                    />
                  </span>
                </span>
              </button>
              <div className="absolute top-2 right-1.5 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
                <MenuRoot>
                  <MenuTrigger asChild>
                    <IconButton
                      size="sm"
                      label={t('trees.menu', { name: tree.name })}
                      icon={<Ellipsis size={14} strokeWidth={1.75} />}
                    />
                  </MenuTrigger>
                  <MenuContent>
                    <MenuItem
                      icon={<Pencil size={14} strokeWidth={1.75} />}
                      onSelect={() => {
                        openTreeForm({ mode: 'edit', treeId: tree.id });
                      }}
                    >
                      {t('trees.edit')}
                    </MenuItem>
                    <MenuItem
                      icon={<ArrowUp size={14} strokeWidth={1.75} />}
                      disabled={index === 0}
                      onSelect={() => {
                        void skillActions.reorderTree(items, tree.id, index - 1);
                      }}
                    >
                      {t('trees.move_up')}
                    </MenuItem>
                    <MenuItem
                      icon={<ArrowDown size={14} strokeWidth={1.75} />}
                      disabled={index === trees.length - 1}
                      onSelect={() => {
                        void skillActions.reorderTree(items, tree.id, index + 1);
                      }}
                    >
                      {t('trees.move_down')}
                    </MenuItem>
                    <MenuItem
                      tone="danger"
                      icon={<Trash2 size={14} strokeWidth={1.75} />}
                      onSelect={() => {
                        void skillActions.deleteTree(tree.id);
                      }}
                    >
                      {t('trees.delete')}
                    </MenuItem>
                  </MenuContent>
                </MenuRoot>
              </div>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
