import type { GoalWithProgress } from './modules/goals/goal-view.util';
import type { StoicGoalView } from './modules/insights/stoic/goal-signals';
export function f(g: GoalWithProgress): StoicGoalView['percent'] { return g.percent; }
