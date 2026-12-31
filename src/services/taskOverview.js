import { apiClient } from '../utils/apiClient';

// Every real task the signed-in user is involved with in any way —
// personal, assigned-to-them, and every group task in a group they
// belong to — status-counted. Unlike Task Reliability, this does NOT
// filter by who assigned the task; it is a plain activity summary
// matching what the History / Group History screens show.
export const getTaskOverview = () => apiClient('/Task/overview');
