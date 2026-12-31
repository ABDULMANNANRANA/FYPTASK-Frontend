import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useTaskOverview } from '../hooks/useTaskOverview';
import { reliabilityMeta } from './TaskReliabilityCard';

// Same default thresholds as TaskReliabilityService (appsettings:
// TaskReliability:*) — duplicated only for this purely cosmetic,
// self-view display. The scored, assignment-time reliability shown
// to a CREATOR (AddTaskForm/ForwardTaskTo/required-members badge)
// always comes from the real backend-computed score and is untouched
// by this card.
const EXCELLENT = 90, GOOD = 75, AVERAGE = 50;
const categoryFor = rate => {
  if (rate >= EXCELLENT) return 'Excellent';
  if (rate >= GOOD) return 'Good';
  if (rate >= AVERAGE) return 'Average';
  return 'Low';
};

/**
 * "Task Performance Summary" — one merged card: the big percentage and
 * progress bar are computed from the user's WHOLE real task history
 * (personal + group, every task they're involved with), not just the
 * narrower set of tasks someone else assigned them. The breakdown grid
 * below shows the same real counts behind that percentage.
 */
const TaskOverviewCard = ({ name }) => {
  const { data, loading } = useTaskOverview();
  if (loading) {
    return (
      <View style={[styles.card, styles.loadingCard]}>
        <ActivityIndicator color="#94A3B8" />
      </View>
    );
  }
  if (!data) return null;

  const eligible = data.done + data.expired + data.ignored;
  const hasScore = eligible > 0;
  const rate = hasScore ? Math.round((data.done * 1000) / eligible) / 10 : null;
  const category = hasScore ? categoryFor(rate) : 'NotEnoughData';
  const meta = reliabilityMeta(category);
  const pillLabel = category === 'NotEnoughData' ? 'Not Enough Data' : `${meta.label} Performance`;

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Task Performance Summary</Text>
        <View style={[styles.pill, { backgroundColor: `${meta.color}26`, borderColor: meta.color }]}>
          <Text style={[styles.pillText, { color: meta.color }]}>{pillLabel}</Text>
        </View>
      </View>

      {name ? <Text style={styles.name} numberOfLines={1}>{name}</Text> : null}

      {hasScore ? (
        <>
          <Text style={[styles.percent, { color: meta.color }]}>{rate}%</Text>
          <Text style={styles.caption}>Based on every real task you're involved with</Text>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${Math.max(0, Math.min(100, rate))}%`, backgroundColor: meta.color }]} />
          </View>
        </>
      ) : (
        <Text style={styles.caption}>Not enough task history yet to calculate a rate.</Text>
      )}

      <View style={styles.grid}>
        <View style={styles.gridRow}>
          <View style={styles.gridCell}>
            <Text style={styles.gridLabel}>Completed</Text>
            <Text style={styles.gridValue}>{data.done}</Text>
          </View>
          <View style={styles.gridCell}>
            <Text style={styles.gridLabel}>Expired</Text>
            <Text style={styles.gridValue}>{data.expired}</Text>
          </View>
        </View>
        <View style={styles.gridRow}>
          <View style={styles.gridCell}>
            <Text style={styles.gridLabel}>Ignored</Text>
            <Text style={styles.gridValue}>{data.ignored}</Text>
          </View>
          <View style={styles.gridCell}>
            <Text style={styles.gridLabel}>Pending</Text>
            <Text style={styles.gridValue}>{data.pending}</Text>
          </View>
        </View>
      </View>

      <Text style={styles.total}>{data.totalTasks} total task{data.totalTasks === 1 ? '' : 's'}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  card: { backgroundColor: '#111417', borderRadius: 16, padding: 18, gap: 10 },
  loadingCard: { minHeight: 120, alignItems: 'center', justifyContent: 'center' },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  title: { color: '#F8FAFC', fontSize: 15, fontWeight: '700', flexShrink: 1 },
  pill: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 5 },
  pillText: { fontSize: 11, fontWeight: '700' },
  name: { color: '#F8FAFC', fontSize: 17, fontWeight: '700' },
  percent: { fontSize: 36, fontWeight: '800', marginTop: 2 },
  caption: { color: '#94A3B8', fontSize: 12 },
  track: { height: 8, borderRadius: 4, backgroundColor: '#2A2F36', overflow: 'hidden', marginTop: 4 },
  fill: { height: '100%', borderRadius: 4 },
  grid: { marginTop: 8, gap: 14 },
  gridRow: { flexDirection: 'row', gap: 24 },
  gridCell: { flex: 1, gap: 3 },
  gridLabel: { color: '#94A3B8', fontSize: 12 },
  gridValue: { color: '#F8FAFC', fontSize: 18, fontWeight: '700' },
  total: { color: '#CBD5E1', fontSize: 11, marginTop: 2 },
});

export default TaskOverviewCard;
