/**
 * Life-area actions (docs/features/goals.md "Areas"): seeded areas are ordinary rows the user can
 * rename, recolour, reorder and delete. Deleting an area keeps its goals (they simply have no
 * area); undo puts the area and the links back.
 */
import type { Repositories } from '@/db/instance';
import {
  areaPatchSchema,
  newAreaSchema,
  type Area,
  type AreaPatch,
  type NewAreaInput,
} from '@/domain/goals/types';
import { computeReorder, orderAfter, type OrderedItem } from '@/domain/tasks/ordering';
import type { DomainEventMap, EventBus } from '@/services/bus';
import type { UndoStack } from '@/services/undo';
import { GoalError, type ActionOptions } from './service';

export interface AreaServiceDeps {
  repos: Repositories;
  bus: EventBus<DomainEventMap>;
  undo: UndoStack;
}

type AreaColumns = Parameters<Repositories['areas']['update']>[1];

export function createAreaService(deps: AreaServiceDeps) {
  const { repos, bus, undo } = deps;

  const changed = (): void => {
    bus.emit({ type: 'areas.changed' });
  };

  async function requireArea(id: string): Promise<Area> {
    const area = await repos.areas.get(id);
    if (area) return area;
    throw new GoalError('area_not_found', `Area ${id} not found`);
  }

  async function createArea(input: NewAreaInput, options: ActionOptions = {}): Promise<Area> {
    const parsed = newAreaSchema.parse(input);
    const area = await repos.inTx(async (r) => {
      const id = await r.areas.insert({
        ...parsed,
        sortOrder: orderAfter(await r.areas.maxSortOrder()),
      });
      const created = await r.areas.get(id);
      if (!created) throw new GoalError('area_not_found', 'The area disappeared');
      return created;
    });
    changed();
    if (options.record !== false) {
      undo.push({
        kind: 'area_changed',
        params: { name: area.name },
        undo: () => removeInternal(area.id).then(() => undefined),
        redo: () => restoreInternal(area, []),
      });
    }
    return area;
  }

  async function writeChanges(id: string, columns: AreaColumns): Promise<void> {
    await repos.inTx(async (r) => {
      await requireAreaIn(r, id);
      await r.areas.update(id, columns);
    });
    changed();
  }

  async function requireAreaIn(r: Pick<Repositories, 'areas'>, id: string): Promise<Area> {
    const area = await r.areas.get(id);
    if (area) return area;
    throw new GoalError('area_not_found', `Area ${id} not found`);
  }

  async function updateArea(
    id: string,
    patch: AreaPatch,
    options: ActionOptions = {},
  ): Promise<Area> {
    const valid = areaPatchSchema.parse(patch);
    const { before, forward, inverse } = await repos.inTx(async (r) => {
      const current = await requireAreaIn(r, id);
      const forwardColumns: Record<string, unknown> = {};
      const inverseColumns: Record<string, unknown> = {};
      for (const [key, rawValue] of Object.entries(valid)) {
        const value: unknown = rawValue;
        const previous = current[key as keyof Area];
        if (value !== undefined && value !== previous) {
          forwardColumns[key] = value;
          inverseColumns[key] = previous;
        }
      }
      if (Object.keys(forwardColumns).length > 0) await r.areas.update(id, forwardColumns);
      return { before: current, forward: forwardColumns, inverse: inverseColumns };
    });
    if (Object.keys(forward).length > 0) {
      changed();
      if (options.record !== false) {
        undo.push({
          kind: 'area_changed',
          params: { name: before.name },
          undo: () => writeChanges(id, inverse),
          redo: () => writeChanges(id, forward),
        });
      }
    }
    return requireArea(id);
  }

  /** Deletes the area for good; returns the goals that belonged to it (for undo). */
  async function removeInternal(
    id: string,
  ): Promise<{ area: Area; goalIds: string[] } | undefined> {
    const result = await repos.inTx(async (r) => {
      const area = await r.areas.get(id);
      if (!area) return undefined;
      const goalIds = await r.areas.goalIds(id);
      await r.areas.delete(id);
      return { area, goalIds };
    });
    if (result) changed();
    return result;
  }

  async function restoreInternal(area: Area, goalIds: readonly string[]): Promise<void> {
    await repos.inTx(async (r) => {
      if (await r.areas.get(area.id)) return;
      await r.areas.insert({
        id: area.id,
        name: area.name,
        color: area.color,
        icon: area.icon,
        sortOrder: area.sortOrder,
        createdAt: area.createdAt,
      });
      await r.areas.setGoalsArea(goalIds, area.id);
    });
    changed();
  }

  async function deleteArea(id: string, options: ActionOptions = {}): Promise<void> {
    const first = await removeInternal(id);
    if (!first) return;
    if (options.record !== false) {
      let goalIds = first.goalIds;
      undo.push({
        kind: 'area_changed',
        params: { name: first.area.name },
        undo: () => restoreInternal(first.area, goalIds),
        redo: async () => {
          goalIds = (await removeInternal(id))?.goalIds ?? goalIds;
        },
      });
    }
  }

  async function applySortOrders(
    orders: readonly { id: string; sortOrder: number }[],
  ): Promise<void> {
    await repos.inTx(async (r) => {
      for (const order of orders) await r.areas.update(order.id, { sortOrder: order.sortOrder });
    });
    changed();
  }

  async function reorderArea(
    items: readonly OrderedItem[],
    movedId: string,
    targetIndex: number,
    options: ActionOptions = {},
  ): Promise<void> {
    const updates = computeReorder(items, movedId, targetIndex);
    if (updates.length === 0) return;
    const previous = updates.map((update) => ({
      id: update.id,
      sortOrder: items.find((item) => item.id === update.id)?.sortOrder ?? update.sortOrder,
    }));
    await applySortOrders(updates);
    if (options.record !== false) {
      const name = (await repos.areas.get(movedId))?.name ?? '';
      undo.push({
        kind: 'area_changed',
        params: { name },
        undo: () => applySortOrders(previous),
        redo: () => applySortOrders(updates),
      });
    }
  }

  return { createArea, updateArea, deleteArea, reorderArea };
}

export type AreaService = ReturnType<typeof createAreaService>;
