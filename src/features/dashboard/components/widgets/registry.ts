import {
  Activity,
  BarChart3,
  CheckSquare,
  Flame,
  ListChecks,
  Network,
  NotebookPen,
  Quote,
  Repeat,
  Sparkles,
  Target,
  Timer,
  Trophy,
  CalendarClock,
  type LucideIcon,
} from 'lucide-react';
import type { ComponentType } from 'react';
import type { WidgetId } from '@/domain/dashboard/widgets';
import { AiTipWidget } from './AiTipWidget';
import { ActiveGoalsSettings, ActiveGoalsWidget } from './ActiveGoalsWidget';
import { ActivityHeatmapWidget, XpChartSettings, XpChartWidget } from './ChartWidgets';
import { FocusTimerWidget } from './FocusTimerWidget';
import { HabitsTodayWidget } from './HabitsTodayWidget';
import { LevelCardWidget } from './LevelCardWidget';
import { QuickNoteWidget } from './QuickNoteWidget';
import { QuoteSettings, QuoteWidget } from './QuoteWidget';
import { RecentAchievementsWidget } from './RecentAchievementsWidget';
import { SkillFocusSettings, SkillFocusWidget } from './SkillFocusWidget';
import { StreakWidget } from './StreakWidget';
import { TodayTasksSettings, TodayTasksWidget } from './TodayTasksWidget';
import { UpcomingSettings, UpcomingWidget } from './UpcomingWidget';

export interface WidgetDefinition {
  icon: LucideIcon;
  Component: ComponentType;
  /** The body of the small settings popover; widgets without options have none. */
  Settings?: ComponentType;
}

/** Every widget of the library (docs/features/stats-and-dashboard.md). `ai_tip` arrived with the AI (M8). */
export const WIDGETS: Record<WidgetId, WidgetDefinition> = {
  level_card: { icon: Trophy, Component: LevelCardWidget },
  streak: { icon: Flame, Component: StreakWidget },
  today_tasks: { icon: ListChecks, Component: TodayTasksWidget, Settings: TodayTasksSettings },
  habits_today: { icon: Repeat, Component: HabitsTodayWidget },
  active_goals: { icon: Target, Component: ActiveGoalsWidget, Settings: ActiveGoalsSettings },
  upcoming: { icon: CalendarClock, Component: UpcomingWidget, Settings: UpcomingSettings },
  xp_chart: { icon: BarChart3, Component: XpChartWidget, Settings: XpChartSettings },
  activity_heatmap: { icon: Activity, Component: ActivityHeatmapWidget },
  skill_focus: { icon: Network, Component: SkillFocusWidget, Settings: SkillFocusSettings },
  recent_achievements: { icon: CheckSquare, Component: RecentAchievementsWidget },
  quick_note: { icon: NotebookPen, Component: QuickNoteWidget },
  focus_timer: { icon: Timer, Component: FocusTimerWidget },
  quote: { icon: Quote, Component: QuoteWidget, Settings: QuoteSettings },
  ai_tip: { icon: Sparkles, Component: AiTipWidget },
};
