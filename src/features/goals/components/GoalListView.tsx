import { useCallback, useRef, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';
import {
  groupRoots,
  type GoalForest,
  type GoalGrouping,
  type GoalSort,
} from '@/domain/goals/filter';
import type { Area } from '@/domain/goals/types';
import type { GoalView } from '@/domain/goals/view';
import { useRowDrag } from '@/lib/useRowDrag';
import { goalActions } from '../actions';
import { GoalCard } from './GoalCard';
import { GoalIcon } from './GoalIcon';

interface SiblingsProps {
  items: readonly GoalView[];
  forest: GoalForest;
  areasById: ReadonlyMap<string, Area>;
  showArea: boolean;
  /** Dragging only makes sense in the manual order. */
  sortable: boolean;
  depth: number;
}

/**
 * One level of sibling goals, each followed by its own sub-goals (indented). Every level owns its
 * drag-and-drop, so reordering never mixes goals of different parents.
 */
function Siblings({
  items,
  forest,
  areasById,
  showArea,
  sortable,
  depth,
}: SiblingsProps): ReactElement {
  const containerRef = useRef<HTMLDivElement>(null);
  const onDrop = useCallback(
    (id: string, targetIndex: number) => {
      void goalActions.reorder(
        items.map((view) => ({ id: view.goal.id, sortOrder: view.goal.sortOrder })),
        id,
        targetIndex,
      );
    },
    [items],
  );
  const { drag, onGripPointerDown, onGripPointerMove, onGripPointerEnd } = useRowDrag(
    containerRef,
    onDrop,
  );

  return (
    <div
      ref={containerRef}
      role="list"
      data-sort-container=""
      className={depth > 0 ? 'ml-6' : undefined}
    >
      {items.map((view) => {
        const id = view.goal.id;
        const children = forest.children.get(id) ?? [];
        const active = drag?.id === id;
        return (
          <div key={id} role="listitem">
            <GoalCard
              view={view}
              area={view.goal.areaId ? areasById.get(view.goal.areaId) : undefined}
              variant="row"
              showArea={showArea}
              drag={
                sortable
                  ? {
                      dragging: active,
                      dropBefore: drag !== null && drag.id !== id && drag.dropBeforeId === id,
                      offsetY: active ? drag.offsetY : 0,
                      onGripPointerDown,
                      onGripPointerMove,
                      onGripPointerEnd,
                    }
                  : undefined
              }
            />
            {children.length > 0 ? (
              <Siblings
                items={children}
                forest={forest}
                areasById={areasById}
                showArea={showArea}
                sortable={sortable}
                depth={depth + 1}
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

interface GoalListViewProps {
  forest: GoalForest;
  areas: readonly Area[];
  groupBy: GoalGrouping;
  sort: GoalSort;
}

/** Goals grouped by area or by status, sub-goals nested under their parent. */
export function GoalListView({ forest, areas, groupBy, sort }: GoalListViewProps): ReactElement {
  const { t } = useTranslation('goals');
  const groups = groupRoots(forest.roots, groupBy, areas);
  const areasById = new Map(areas.map((area) => [area.id, area]));

  return (
    <div className="space-y-6">
      {groups.map((group) => {
        const area = group.areaId ? areasById.get(group.areaId) : undefined;
        const heading =
          group.status !== null
            ? t(`status_group.${group.status}`)
            : (area?.name ?? t('list.no_area'));
        return (
          <section key={group.key} aria-label={heading}>
            <h2 className="mb-1.5 flex items-center gap-2 px-2 text-[12px] font-medium tracking-wider text-text-faint uppercase">
              {area ? <GoalIcon name={area.icon} color={area.color} size={20} /> : null}
              {heading}
              <span className="tabular font-normal">{group.roots.length}</span>
            </h2>
            <Siblings
              items={group.roots}
              forest={forest}
              areasById={areasById}
              showArea={groupBy === 'status'}
              // Dragging among the roots of a group needs the manual order and, for the
              // status grouping, no cross-group moves — so it is limited to area groups.
              sortable={sort === 'manual' && groupBy === 'area'}
              depth={0}
            />
          </section>
        );
      })}
    </div>
  );
}
