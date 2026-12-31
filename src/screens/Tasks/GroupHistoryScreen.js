import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  SectionList,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { taskPriorityMeta } from '../../utils/taskPriority';
import Icon from '@react-native-vector-icons/ionicons';

import { useTheme } from '../../context/ThemeContext';
import { apiClient } from '../../utils/apiClient';
import { isDoneStatus, isExpiredTask, isIgnoredStatus } from '../../utils/taskStatus';
import { useVipUserIds } from '../../hooks/useVipUserIds';
import VipBadge from '../../components/VipBadge';

const goToLogin = navigation => {
  navigation.reset({
    index: 0,
    routes: [{ name: 'AuthStack', state: { routes: [{ name: 'Login' }] } }],
  });
};

// The API sends local wall-clock values ("2026-12-22", "14:30:00"), so they are
// formatted as text to avoid any time-zone conversion.
const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const formatDate = value => {
  const [year, month, day] = String(value).slice(0, 10).split('-').map(Number);
  return year && month && day
    ? `${day} ${MONTHS[month - 1]} ${year}`
    : String(value);
};

const formatTime = value => {
  const [hours, minutes] = String(value).split(':').map(Number);
  if (!Number.isFinite(hours)) return String(value);
  const suffix = hours >= 12 ? 'PM' : 'AM';
  return `${hours % 12 || 12}:${String(minutes || 0).padStart(2, '0')} ${suffix}`;
};

// updatedAt is written when a task is marked Done; there is no separate column.
const completedLabel = value =>
  `${formatDate(value)}, ${formatTime(String(value).slice(11, 16))}`;

const dueLabel = task => {
  if (!task.dueDate) return 'No due date';
  const date = formatDate(task.dueDate);
  return task.dueTime ? `${date}, ${formatTime(task.dueTime)}` : date;
};

const expiredLabel = task =>
  task.dueTime ? dueLabel(task) : `End of ${formatDate(task.dueDate)}`;

// Tasks have no category column, so the category is the kind of task.
const categoryOf = task => {
  if (task.isGroupArrival) return 'Group arrival';
  if (task.latitude != null && task.longitude != null) return 'Location-based';
  return task.isTimeBased && task.dueTime ? 'Time-based' : 'Non time-based';
};

const newestFirst = keyOf => (a, b) => {
  const left = keyOf(a);
  const right = keyOf(b);
  if (left === right) return 0;
  return left < right ? 1 : -1;
};

const completedKey = task => String(task.updatedAt || '');

const deadlineKey = task =>
  `${String(task.dueDate).slice(0, 10)}T${task.dueTime || '23:59:59'}`;

const splitHistory = (tasks, now) => ({
  completed: tasks
    .filter(task => isDoneStatus(task.status))
    .sort(newestFirst(completedKey)),
  expired: tasks
    .filter(task => isExpiredTask(task, now))
    .sort(newestFirst(deadlineKey)),
  ignored: tasks
    .filter(task => isIgnoredStatus(task.status))
    .sort(newestFirst(completedKey)),
});

const Detail = ({ icon, text, color, trailing }) => (
  <View style={styles.detailRow}>
    <Icon name={icon} size={13} color={color} style={styles.detailIcon} />
    <Text style={[styles.detailText, { color }]}>{text}</Text>
    {trailing || null}
  </View>
);

const GroupHistoryScreen = ({ navigation, route }) => {
  const { theme, isDark } = useTheme();
  const groupId = route?.params?.groupId ?? null;
  const groupName = route?.params?.groupName || 'Group';
  const { vipUserIds } = useVipUserIds();

  // The result remembers its group, so one group's history is never shown for another.
  const [result, setResult] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const latestRequest = useRef(0);

  const colors = {
    subText: isDark ? '#A1A1AA' : '#4B5563',
    border: isDark ? '#3F3F46' : '#D1D5DB',
    done: isDark ? '#34D399' : '#047857',
    expired: isDark ? '#F87171' : '#B91C1C',
    ignored: isDark ? '#FBBF24' : '#B45309',
  };

  const load = useCallback(async () => {
    latestRequest.current += 1;
    const request = latestRequest.current;

    try {
      if (groupId == null) throw new Error('Group ID was not provided.');

      // The dashboard endpoint returns every task of this group (members only).
      const response = await apiClient(
        `/Task/group/${encodeURIComponent(groupId)}/dashboard`,
      );
      if (request !== latestRequest.current) return;

      const tasks = Array.isArray(response?.tasks) ? response.tasks : [];
      setResult({ groupId, ...splitHistory(tasks, new Date()) });
    } catch (failure) {
      if (request !== latestRequest.current) return;
      const message = String(failure?.message || '');

      if (message.startsWith('Session expired')) {
        Alert.alert('Session Expired', 'Please login again.', [
          { text: 'OK', onPress: () => goToLogin(navigation) },
        ]);
      }

      setResult({
        groupId,
        error: /status 403/.test(message)
          ? "You don't have access to this group."
          : message || 'Could not load group history.',
      });
    } finally {
      if (request === latestRequest.current) setRefreshing(false);
    }
  }, [groupId, navigation]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const current = result && result.groupId === groupId ? result : null;

  const handleRefresh = () => {
    setRefreshing(true);
    load();
  };

  const handleRetry = () => {
    setResult(null);
    load();
  };

  const openTask = task => {
    navigation.navigate('TaskGroupOverviewScreen', {
      task,
      groupId: Number(groupId),
      groupName,
    });
  };

  const renderTask = ({ item, section }) => {
    const done = section.key === 'completed';
    const ignored = section.key === 'ignored';
    const accent = done ? '#10B981' : ignored ? '#F59E0B' : '#EF4444';

    return (
      <TouchableOpacity
        style={[
          styles.card,
          { backgroundColor: theme.card, borderColor: colors.border },
        ]}
        activeOpacity={0.75}
        onPress={() => openTask(item)}
        testID={`group-history-task-${item.id}`}
      >
        <View style={[styles.accentStrip, { backgroundColor: accent }]} />

        <View style={styles.cardBody}>
          <View style={styles.titleRow}>
            <Icon
              name={done ? 'checkmark-circle' : ignored ? 'eye-off' : 'alert-circle'}
              size={22}
              color={accent}
            />
            <Text style={[styles.title, { color: theme.text }]} numberOfLines={2}>
              {item.title || 'Untitled Task'}
            </Text>
            <VipBadge visible={
              (!!item.assignedTo && vipUserIds.has(item.assignedTo)) ||
              (!!item.createdBy && vipUserIds.has(item.createdBy))
            } />
            {/* Task priority chip */}
            {item.priority ? (
              <Text
                style={[
                  styles.chip,
                  {
                    backgroundColor: taskPriorityMeta(item.priority).color,
                    color: '#FFFFFF',
                  },
                ]}
              >
                {taskPriorityMeta(item.priority).label}
              </Text>
            ) : null}
            <Text style={[styles.chip, done ? styles.doneChip : styles.expiredChip]}>
              {item.status || 'Pending'}
            </Text>
          </View>

          {item.description ? (
            <Text
              style={[styles.description, { color: colors.subText }]}
              numberOfLines={3}
            >
              {item.description}
            </Text>
          ) : null}

          {item.isGroupArrival ? (
            <Detail
              icon="people-outline"
              text={`Required members arrived: ${item.arrivedCount ?? 0} of ${item.requiredCount ?? 0}${
                item.destinationName ? ` • ${item.destinationName}` : ''
              }`}
              color={colors.subText}
            />
          ) : (
            <Detail
              icon="person-outline"
              text={`Assigned to: ${item.assignedToName || 'Not assigned (open to the group)'}`}
              color={colors.subText}
              trailing={<VipBadge visible={!!item.assignedTo && vipUserIds.has(item.assignedTo)} />}
            />
          )}
          <Detail
            icon="create-outline"
            text={`Created by: ${item.createdByName || 'Unknown'}`}
            color={colors.subText}
            trailing={<VipBadge visible={!!item.createdBy && vipUserIds.has(item.createdBy)} />}
          />
          {done && item.updatedAt ? (
            <Detail
              icon="checkmark-done-outline"
              text={`Completed: ${completedLabel(item.updatedAt)}`}
              color={colors.done}
            />
          ) : null}
          <Detail
            icon="calendar-outline"
            text={`Due: ${dueLabel(item)}`}
            color={colors.subText}
          />
          {!done && !ignored ? (
            <Detail
              icon="time-outline"
              text={`Expired: ${expiredLabel(item)}`}
              color={colors.expired}
            />
          ) : null}
          {ignored ? (
            <Detail
              icon="eye-off-outline"
              text="Ignored by the assignee"
              color={colors.ignored}
            />
          ) : null}
          <Detail
            icon="pricetag-outline"
            text={`Category: ${categoryOf(item)}`}
            color={colors.subText}
          />
        </View>
      </TouchableOpacity>
    );
  };

  const renderSectionHeader = ({ section }) => (
    <View style={styles.sectionHeader}>
      <Icon name={section.icon} size={18} color={section.color} />
      <Text style={[styles.sectionTitle, { color: theme.text }]}>
        {section.title}
      </Text>
      <View style={[styles.countBadge, { backgroundColor: section.badge }]}>
        <Text style={styles.countText} testID={`group-history-count-${section.key}`}>
          {section.data.length}
        </Text>
      </View>
    </View>
  );

  const renderSectionFooter = ({ section }) =>
    section.data.length === 0 ? (
      <View
        style={[
          styles.emptyCard,
          { backgroundColor: theme.card, borderColor: colors.border },
        ]}
      >
        <Icon name={section.icon} size={34} color={colors.subText} />
        <Text style={[styles.emptyTitle, { color: theme.text }]}>
          {section.emptyTitle}
        </Text>
        <Text style={[styles.emptyText, { color: colors.subText }]}>
          {section.emptyText}
        </Text>
      </View>
    ) : null;

  const renderContent = () => {
    if (!current) {
      return (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#2563EB" />
          <Text style={[styles.stateText, { color: theme.text }]}>
            Loading history...
          </Text>
        </View>
      );
    }

    if (current.error) {
      return (
        <View style={styles.center}>
          <Icon name="cloud-offline-outline" size={44} color={theme.text} />
          <Text style={[styles.stateText, { color: theme.text }]}>
            {current.error}
          </Text>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={handleRetry}
            testID="group-history-retry"
          >
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return (
      <SectionList
        sections={[
          {
            key: 'completed',
            title: 'Completed Tasks',
            icon: 'checkmark-circle',
            color: colors.done,
            badge: '#047857',
            data: current.completed,
            emptyTitle: 'No completed tasks yet',
            emptyText: 'Group tasks marked Done will appear here.',
          },
          {
            key: 'expired',
            title: 'Expired Tasks',
            icon: 'alert-circle',
            color: colors.expired,
            badge: '#B91C1C',
            data: current.expired,
            emptyTitle: 'No expired tasks',
            emptyText: 'Unfinished tasks appear here after their due date passes.',
          },
          {
            key: 'ignored',
            title: 'Ignored Tasks',
            icon: 'eye-off',
            color: colors.ignored,
            badge: '#B45309',
            data: current.ignored,
            emptyTitle: 'No ignored tasks',
            emptyText: 'Tasks explicitly ignored by their assignee appear here.',
          },
        ]}
        keyExtractor={item => String(item.id)}
        renderItem={renderTask}
        renderSectionHeader={renderSectionHeader}
        renderSectionFooter={renderSectionFooter}
        stickySectionHeadersEnabled={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
        }
      />
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]}>
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={theme.headerBox}
      />

      <View style={[styles.header, { backgroundColor: theme.headerBox }]}>
        <TouchableOpacity
          style={styles.headerButton}
          onPress={() => navigation.goBack()}
          accessibilityLabel="Go back"
        >
          <Icon name="arrow-back" size={22} color={theme.text} />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <Text style={[styles.headerTitle, { color: theme.text }]}>
            Group History
          </Text>
          <Text
            style={[styles.headerSubtitle, { color: colors.subText }]}
            numberOfLines={1}
          >
            {groupName}
          </Text>
        </View>

        <View style={styles.headerButton} />
      </View>

      {renderContent()}
    </SafeAreaView>
  );
};

export default GroupHistoryScreen;

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  headerButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  headerSubtitle: {
    fontSize: 11,
    marginTop: 2,
  },
  listContent: {
    width: '100%',
    maxWidth: 650,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 32,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 10,
    gap: 8,
  },
  sectionTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '800',
  },
  countBadge: {
    minWidth: 28,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
    alignItems: 'center',
  },
  countText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  card: {
    flexDirection: 'row',
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 10,
  },
  accentStrip: {
    width: 4,
  },
  cardBody: {
    flex: 1,
    padding: 12,
    gap: 4,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
  },
  chip: {
    fontSize: 10,
    fontWeight: '800',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
  },
  doneChip: {
    backgroundColor: '#D1FAE5',
    color: '#065F46',
  },
  expiredChip: {
    backgroundColor: '#FEE2E2',
    color: '#991B1B',
  },
  description: {
    fontSize: 12,
    marginBottom: 2,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  detailIcon: {
    marginRight: 6,
  },
  detailText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '500',
  },
  emptyCard: {
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 16,
    marginBottom: 10,
    gap: 6,
  },
  emptyTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  emptyText: {
    fontSize: 12,
    textAlign: 'center',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 12,
  },
  stateText: {
    fontSize: 13,
    fontWeight: '500',
    textAlign: 'center',
  },
  retryButton: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 10,
  },
  retryText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
});