import { apiClient } from '../utils/apiClient';

// Rule-based Task Responsibility & Reliability Analysis — read-only
// historical summary for one user, shown to a creator before they
// assign/forward a task to them. See TODOLISTAPI's
// Services/TaskReliabilityService.cs for how the numbers are computed
// (no AI/ML — plain counts from existing task/assignment history).
export const getUserReliability = userId =>
  apiClient(`/TaskReliability/user/${encodeURIComponent(userId)}`);
