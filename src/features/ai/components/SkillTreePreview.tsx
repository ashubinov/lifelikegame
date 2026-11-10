import { useMemo, type ReactElement } from 'react';
import type { ProposalOperation } from '@/domain/ai/operations';
import { computeTiers } from '@/domain/skills/graph';

interface SkillTreePreviewProps {
  ops: readonly ProposalOperation[];
  /** Operation indexes that are ticked. */
  selected: ReadonlySet<number>;
}

const NODE_W = 92;
const NODE_H = 26;
const GAP_X = 14;
const GAP_Y = 30;

/**
 * A small read-only picture of the skills a proposal adds, layered by prerequisite depth. It is
 * drawn as SVG so the chat does not have to load the whole React Flow canvas.
 */
export function SkillTreePreview({ ops, selected }: SkillTreePreviewProps): ReactElement | null {
  const layout = useMemo(() => {
    const skills = ops.flatMap((op, index) =>
      op.op === 'create_skill' && selected.has(index) ? [{ id: op.tempId, name: op.name }] : [],
    );
    if (skills.length === 0) return null;
    const ids = new Set(skills.map((skill) => skill.id));
    const edges = ops.flatMap((op, index) =>
      op.op === 'create_skill_edge' &&
      selected.has(index) &&
      ids.has(op.fromRef) &&
      ids.has(op.toRef)
        ? [{ fromSkillId: op.fromRef, toSkillId: op.toRef }]
        : [],
    );
    const tiers = computeTiers(
      skills.map((skill) => skill.id),
      edges,
    );
    const rows = new Map<number, string[]>();
    for (const skill of skills) {
      const tier = tiers.get(skill.id) ?? 0;
      rows.set(tier, [...(rows.get(tier) ?? []), skill.id]);
    }
    const widest = Math.max(...[...rows.values()].map((row) => row.length));
    const width = widest * NODE_W + (widest - 1) * GAP_X;
    const position = new Map<string, { x: number; y: number }>();
    for (const [tier, row] of rows) {
      const rowWidth = row.length * NODE_W + (row.length - 1) * GAP_X;
      row.forEach((id, column) => {
        position.set(id, {
          x: (width - rowWidth) / 2 + column * (NODE_W + GAP_X),
          y: tier * (NODE_H + GAP_Y),
        });
      });
    }
    const height = (Math.max(...rows.keys()) + 1) * (NODE_H + GAP_Y) - GAP_Y;
    return { skills, edges, position, width, height };
  }, [ops, selected]);

  if (!layout) return null;
  return (
    <div className="overflow-x-auto rounded-md border border-border bg-bg-sunken p-2">
      <svg
        role="img"
        aria-hidden="true"
        width={layout.width}
        height={layout.height}
        viewBox={`0 0 ${String(layout.width)} ${String(layout.height)}`}
        className="mx-auto block"
      >
        {layout.edges.map((edge) => {
          const from = layout.position.get(edge.fromSkillId);
          const to = layout.position.get(edge.toSkillId);
          if (!from || !to) return null;
          const x1 = from.x + NODE_W / 2;
          const y1 = from.y + NODE_H;
          const x2 = to.x + NODE_W / 2;
          const y2 = to.y;
          const mid = (y1 + y2) / 2;
          return (
            <path
              key={`${edge.fromSkillId}-${edge.toSkillId}`}
              d={`M${String(x1)} ${String(y1)} C${String(x1)} ${String(mid)} ${String(x2)} ${String(mid)} ${String(x2)} ${String(y2)}`}
              fill="none"
              stroke="var(--border-strong)"
              strokeWidth="1"
            />
          );
        })}
        {layout.skills.map((skill) => {
          const at = layout.position.get(skill.id);
          if (!at) return null;
          return (
            <g key={skill.id} transform={`translate(${String(at.x)} ${String(at.y)})`}>
              <rect
                width={NODE_W}
                height={NODE_H}
                rx="6"
                fill="var(--bg-elevated)"
                stroke="var(--border)"
              />
              <text
                x={NODE_W / 2}
                y={NODE_H / 2 + 4}
                textAnchor="middle"
                fontSize="10.5"
                fill="var(--text)"
              >
                {skill.name.length > 14 ? `${skill.name.slice(0, 13)}…` : skill.name}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
