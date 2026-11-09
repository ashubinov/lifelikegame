import type { ReactElement } from 'react';
import { GoalIcon } from '../../goals/components/GoalIcon';

/** Habits wear the same icon set as goals, on a tile tinted with the habit's colour. */
export function HabitIcon(props: {
  name: string | null | undefined;
  color?: string | null;
  size?: number;
  className?: string;
}): ReactElement {
  return <GoalIcon {...props} />;
}
