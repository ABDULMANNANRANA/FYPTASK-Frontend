import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../context/ThemeContext';
import { useTaskReliability } from '../hooks/useTaskReliability';

// Rule-based Task Responsibility & Reliability Analysis — a small,
// read-only, non-blocking summary of a member's historical task
// completion, shown next to an assignment/forward/required-member
// selection so the creator can make an informed decision. Never
// alters the selection itself; renders nothing while loading, on
// error, or when no userId is given, so every screen that uses it
// behaves exactly as before if the lookup is unavailable.
const CATEGORY_META = {
  Excellent: { label: 'Excellent', color: '#16A34A', bg: '#DCFCE7' },
  Good: { label: 'Good', color: '#2563EB', bg: '#DBEAFE' },
  Average: { label: 'Average', color: '#D97706', bg: '#FEF3C7' },
  Low: { label: 'Low', color: '#DC2626', bg: '#FEE2E2' },
  NotEnoughData: { label: 'Not enough data', color: '#64748B', bg: '#E2E8F0' },
};

export const reliabilityMeta = category => CATEGORY_META[category] || CATEGORY_META.NotEnoughData;

/** Small colored dot + short label, for inline use in a list/checklist row. */
export const TaskReliabilityBadge = ({ userId }) => {
  const { data, loading } = useTaskReliability(userId);
  if (loading || !data) return null;
  const meta = reliabilityMeta(data.reliabilityCategory);
  return (
    <View style={[badgeStyles.wrap, { backgroundColor: meta.bg }]}>
      <View style={[badgeStyles.dot, { backgroundColor: meta.color }]} />
      <Text style={[badgeStyles.text, { color: meta.color }]} numberOfLines={1}>
        {data.reliabilityCategory === 'NotEnoughData'
          ? 'New'
          : `${meta.label} · ${data.completionRate}%`}
      </Text>
    </View>
  );
};

/** Full summary card: category, rate, per-category counts, recommendation. */
const TaskReliabilityCard = ({ userId }) => {
  const { theme } = useTheme();
  const { data, loading } = useTaskReliability(userId);
  if (loading || !data) return null;
  const meta = reliabilityMeta(data.reliabilityCategory);
  const text = theme.text || '#0F172A';
  const muted = theme.subText || '#64748B';
  return (
    <View style={[styles.card, { backgroundColor: meta.bg, borderColor: meta.color }]}>
      <View style={styles.headerRow}>
        <View style={[styles.dot, { backgroundColor: meta.color }]} />
        <Text style={[styles.category, { color: meta.color }]}>
          Reliability: {meta.label}
          {data.completionRate != null ? ` (${data.completionRate}%)` : ''}
        </Text>
      </View>
      {data.reliabilityCategory !== 'NotEnoughData' ? (
        <Text style={[styles.counts, { color: muted }]} numberOfLines={2}>
          {data.completedTasks} completed · {data.rejectedTasks} rejected · {data.ignoredTasks} ignored · {data.expiredTasks} expired
          {` (of ${data.totalEligibleTasks})`}
        </Text>
      ) : null}
      <Text style={[styles.recommendation, { color: text }]}>{data.recommendation}</Text>
    </View>
  );
};

const badgeStyles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  text: { fontSize: 11, fontWeight: '700' },
});

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 12, marginTop: 8, gap: 5 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  category: { fontSize: 13, fontWeight: '800' },
  counts: { fontSize: 11, lineHeight: 16 },
  recommendation: { fontSize: 12, lineHeight: 18 },
});

export default TaskReliabilityCard;
