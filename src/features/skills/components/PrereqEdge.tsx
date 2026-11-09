import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type Edge,
  type EdgeProps,
} from '@xyflow/react';
import { memo, type ReactElement } from 'react';
import { useTranslation } from 'react-i18next';

export interface PrereqEdgeData extends Record<string, unknown> {
  requiredLevel: number;
  /** The prerequisite has reached the required level. */
  satisfied: boolean;
}

export type PrereqFlowEdge = Edge<PrereqEdgeData, 'prereq'>;

/**
 * A prerequisite: solid in the accent colour once satisfied, dashed and muted otherwise, with the
 * required level as a small label when it is above 1.
 */
function PrereqEdgeView(props: EdgeProps<PrereqFlowEdge>): ReactElement {
  const { t } = useTranslation('skills');
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected } =
    props;
  const [path, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    borderRadius: 10,
  });
  const satisfied = data?.satisfied ?? false;
  const level = data?.requiredLevel ?? 1;

  return (
    <>
      <BaseEdge
        id={props.id}
        path={path}
        markerEnd={props.markerEnd}
        interactionWidth={16}
        style={{
          stroke: satisfied || selected ? 'var(--accent)' : 'var(--border-strong)',
          strokeWidth: satisfied ? 1.75 : 1.25,
          strokeDasharray: satisfied ? undefined : '5 4',
        }}
      />
      {level > 1 ? (
        <EdgeLabelRenderer>
          <span
            style={{
              transform: `translate(-50%, -50%) translate(${String(labelX)}px, ${String(labelY)}px)`,
            }}
            className="nodrag nopan tabular pointer-events-none absolute rounded-md border border-border bg-bg-elevated px-1 text-[10px] leading-4 text-text-muted"
          >
            {t('edge.level', { level })}
          </span>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}

export const PrereqEdge = memo(PrereqEdgeView);
