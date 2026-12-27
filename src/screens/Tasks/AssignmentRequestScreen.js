import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import Icon from '@react-native-vector-icons/ionicons';
import { useTheme } from '../../context/ThemeContext';
import {
  acceptAssignmentRequest,
  declineAssignmentRequest,
  findMyPendingRequest,
  formatAssignmentDistance,
  formatCountdown,
  secondsUntilDeadline,
} from '../../services/taskAssignment';

// ============================================================
// ASSIGNMENT REQUEST SCREEN (Feature 8, spec §11.B)
// ------------------------------------------------------------
// The private offer only the currently selected member sees:
// task title, description, group, destination, distance, live
// response countdown, and the Accept / Decline decision.
//
// The countdown is display-only: the SERVER persists the deadline
// and advances the offer when it passes (TaskAssignmentTimeout-
// Service), even if this app is closed. When the countdown reaches
// zero the screen flips to an "offer expired" state and refetches.
// ============================================================
const AssignmentRequestScreen = ({ navigation, route }) => {
  const { isDark } = useTheme();
  const theme = useTheme().theme || {};
  const text = theme.text || (isDark ? '#FFFFFF' : '#0F172A');
  const muted = theme.text ? theme.text : isDark ? '#94A3B8' : '#64748B';
  const surface = theme.card || (isDark ? '#1E293B' : '#FFFFFF');
  const background = theme.bg || (isDark ? '#0F172A' : '#EFF6FF');
  const primary = isDark ? '#38BDF8' : '#0284C7';
  const border = isDark ? '#334155' : '#D8E1EA';

  const paramRequestId = route?.params?.requestId;
  const [request, setRequest] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);

  const load = useCallback(async () => {
    try {
      const found = await findMyPendingRequest(paramRequestId);
      setRequest(found);
      setSecondsLeft(found ? secondsUntilDeadline(found.responseDeadline) : 0);
    } catch (_) {
      // Keep whatever is on screen; the watcher retries shortly.
    } finally {
      setLoading(false);
    }
  }, [paramRequestId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setSecondsLeft(seconds =>
        seconds > 0 ? seconds - 1 : 0,
      );
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Countdown hit zero -> refresh; the backend may have already moved
  // the offer to the next member (we get a fresh pending offer or none).
  useEffect(() => {
    if (!loading && request && secondsLeft === 0) {
      const refresh = setTimeout(load, 1200);
      return () => clearTimeout(refresh);
    }
  }, [secondsLeft, request, loading, load]);

  const goBack = () => {
    if (navigation.canGoBack()) navigation.goBack();
    else navigation.navigate('MainStack', { screen: 'GroupDashboard' });
  };

  const respond = async kind => {
    if (!request || busy) return;
    setBusy(true);
    try {
      const response =
        kind === 'accept'
          ? await acceptAssignmentRequest(request.requestId)
          : await declineAssignmentRequest(request.requestId);
      if (!response?.success) {
        throw new Error(response?.message || 'The request is no longer active.');
      }
      setRequest(null);
      Alert.alert(
        kind === 'accept' ? 'Task accepted' : 'Request declined',
        response.message ||
          (kind === 'accept'
            ? 'The task is now assigned to you.'
            : 'The task has been offered to the next nearest member.'),
        [{ text: 'OK', onPress: goBack }],
      );
    } catch (failure) {
      Alert.alert(
        kind === 'accept' ? 'Could not accept' : 'Could not decline',
        failure.message || 'Please try again.',
      );
      load();
    } finally {
      setBusy(false);
    }
  };

  const expired = Boolean(request) && secondsLeft <= 0;

  return (
    <Modal
      visible
      animationType="slide"
      presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : 'fullScreen'}
      onRequestClose={goBack}
    >
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={background} />
      <SafeAreaView style={[styles.screen, { backgroundColor: background }]}>
        <View style={[styles.header, { borderBottomColor: border }]}>
          <TouchableOpacity onPress={goBack} accessibilityLabel="Close" style={styles.back}>
            <Icon name="close" size={24} color={text} />
          </TouchableOpacity>
          <View style={styles.headerCopy}>
            <Text style={[styles.heading, { color: text }]}>Task Assignment Request</Text>
            <Text style={[styles.subheading, { color: muted }]}>
              Private offer — only you received this request
            </Text>
          </View>
          <Icon name="navigate-circle-outline" size={23} color={primary} />
        </View>

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={primary} size="large" />
          </View>
        ) : !request ? (
          <View style={styles.center}>
            <Icon name="checkmark-circle-outline" size={44} color="#10B981" />
            <Text style={[styles.emptyTitle, { color: text }]}>No pending assignment request</Text>
            <Text style={[styles.emptyText, { color: muted }]}>
              You will be notified here the moment a group task is offered to you.
            </Text>
            <TouchableOpacity onPress={goBack} style={[styles.backButton, { borderColor: border }]}>
              <Text style={[styles.backButtonText, { color: primary }]}>Go back</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <View style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
              <View style={styles.badgeRow}>
                <View style={[styles.badge, { backgroundColor: isDark ? '#134E4A' : '#D1FAE5' }]}>
                  <Text style={[styles.badgeText, { color: isDark ? '#6EE7B7' : '#065F46' }]}>
                    {request.isSimulatedLocation ? 'SIMULATED TEST OFFER' : 'NEAREST MEMBER OFFER'}
                  </Text>
                </View>
                {request.sequenceNumber > 1 ? (
                  <View style={[styles.badge, { backgroundColor: isDark ? '#3F2D10' : '#FEF3C7' }]}>
                    <Text style={[styles.badgeText, { color: isDark ? '#FCD34D' : '#92400E' }]}>
                      OFFER #{request.sequenceNumber}
                    </Text>
                  </View>
                ) : null}
              </View>
              <Text style={[styles.taskTitle, { color: text }]}>{request.taskTitle}</Text>
              {request.description ? (
                <Text style={[styles.taskDescription, { color: muted }]}>{request.description}</Text>
              ) : null}
              {request.groupName ? (
                <View style={styles.metaRow}>
                  <Icon name="people-outline" size={16} color={primary} />
                  <Text style={[styles.metaText, { color: text }]}>Group: {request.groupName}</Text>
                </View>
              ) : null}
              <View style={styles.metaRow}>
                <Icon name="location-outline" size={16} color={primary} />
                <Text style={[styles.metaText, { color: text }]}>
                  {request.destinationName || 'Saved destination'}
                </Text>
              </View>
              <View style={styles.metaRow}>
                <Icon name="navigate-outline" size={16} color={primary} />
                <Text style={[styles.metaText, { color: text }]}>
                  {formatAssignmentDistance(request.distanceInMeters) || 'Distance unavailable'} from you
                </Text>
              </View>
            </View>

            <View style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
              <Text style={[styles.countdownLabel, { color: muted }]}>
                {expired ? 'Response window' : 'Time left to respond'}
              </Text>
              <Text
                style={[
                  styles.countdown,
                  { color: expired ? '#DC2626' : secondsLeft <= 30 ? '#F59E0B' : text },
                ]}
              >
                {expired ? 'EXPIRED' : formatCountdown(secondsLeft)}
              </Text>
              <Text style={[styles.helper, { color: muted }]}>
                {expired
                  ? 'The deadline passed — the backend has already moved this task to the next nearest member.'
                  : 'If you do not respond before the deadline, the task is automatically offered to the next nearest member.'}
              </Text>
            </View>

            {!expired ? (
              <View style={styles.actions}>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Accept Task"
                  disabled={busy}
                  onPress={() => respond('accept')}
                  style={[styles.button, styles.acceptButton, busy && styles.disabled]}
                >
                  {busy ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Icon name="checkmark-circle" size={22} color="#FFFFFF" />
                  )}
                  <Text style={styles.acceptText}>Accept Task</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Decline"
                  disabled={busy}
                  onPress={() => respond('decline')}
                  style={[styles.button, styles.declineButton, { borderColor: border }]}
                >
                  <Icon name="close-circle-outline" size={22} color="#DC2626" />
                  <Text style={styles.declineText}>Decline</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                accessibilityRole="button"
                onPress={goBack}
                style={[styles.button, styles.backButtonFull, { borderColor: border }]}
              >
                <Text style={[styles.backButtonText, { color: primary }]}>Go back</Text>
              </TouchableOpacity>
            )}
          </ScrollView>
        )}
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    paddingHorizontal: 20,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    gap: 12,
  },
  back: { paddingVertical: 6, paddingRight: 4 },
  headerCopy: { flex: 1 },
  heading: { fontSize: 20, fontWeight: '800' },
  subheading: { fontSize: 12, marginTop: 2 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24 },
  emptyTitle: { fontSize: 17, fontWeight: '700' },
  emptyText: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  content: { padding: 16, paddingBottom: 32, gap: 14 },
  card: { padding: 18, borderRadius: 16, borderWidth: 1 },
  badgeRow: { flexDirection: 'row', gap: 8, marginBottom: 10, flexWrap: 'wrap' },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  taskTitle: { fontSize: 20, fontWeight: '800', marginBottom: 6 },
  taskDescription: { fontSize: 14, lineHeight: 20, marginBottom: 10 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5 },
  metaText: { fontSize: 14, flex: 1 },
  countdownLabel: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  countdown: { fontSize: 44, fontWeight: '900', marginVertical: 6, fontVariant: ['tabular-nums'] },
  helper: { fontSize: 12, lineHeight: 18 },
  actions: { gap: 10 },
  button: {
    minHeight: 54,
    borderRadius: 12,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 9,
  },
  acceptButton: { backgroundColor: '#0284C7' },
  acceptText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  declineButton: { backgroundColor: 'transparent', borderWidth: 1 },
  declineText: { color: '#DC2626', fontSize: 16, fontWeight: '700' },
  disabled: { opacity: 0.6 },
  backButton: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 10, backgroundColor: 'transparent' },
  backButtonFull: { borderWidth: 1, backgroundColor: 'transparent' },
  backButtonText: { fontSize: 15, fontWeight: '700' },
});

export default AssignmentRequestScreen;
