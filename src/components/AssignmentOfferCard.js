import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Icon from '@react-native-vector-icons/ionicons';
import { useTheme } from '../context/ThemeContext';
import {
  acceptAssignmentRequest,
  declineAssignmentRequest,
  findMyPendingRequest,
  formatAssignmentDistance,
  formatCountdown,
  secondsUntilDeadline,
} from '../services/taskAssignment';
import { navigate } from '../navigation/navigationRef';

// ============================================================
// ASSIGNMENT OFFER CARD (Feature 8, spec §5 — dashboard banner)
// ------------------------------------------------------------
// Compact self-contained banner at the top of the Group Dashboard:
// when the signed-in member holds a PENDING assignment offer it
// shows the task, distance and live countdown with quick
// Accept / Decline actions; when there is no offer it renders
// nothing at all, so other members' dashboards are untouched.
//
// Integrates by poll + focus refresh (same rhythm as the rest of
// the app); the backend remains the timeout authority.
// ============================================================
const ASSIGNMENT_POLL_MS = 15000;

const AssignmentOfferCard = ({ onResponded } = {}) => {
  const { isDark, theme: rawTheme } = useTheme();
  const theme = rawTheme || {};
  const text = theme.text || (isDark ? '#FFFFFF' : '#0F172A');
  const muted = isDark ? '#94A3B8' : '#64748B';
  const surface = theme.card || (isDark ? '#1E293B' : '#FFFFFF');
  const border = isDark ? '#334155' : '#D8E1EA';
  const primary = isDark ? '#38BDF8' : '#0284C7';

  const [request, setRequest] = useState(null);
  const [busy, setBusy] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    try {
      const found = await findMyPendingRequest(null);
      if (!mounted.current) return;
      setRequest(found);
      setSecondsLeft(found ? secondsUntilDeadline(found.responseDeadline) : 0);
    } catch (_) {
      // dashboard loads even when the API is unreachable
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      const interval = setInterval(load, ASSIGNMENT_POLL_MS);
      const appState = AppState.addEventListener('change', state => {
        if (state === 'active') load();
      });
      return () => {
        clearInterval(interval);
        appState?.remove?.();
      };
    }, [load]),
  );

  useEffect(() => {
    if (!request) return;
    const timer = setInterval(() => {
      setSecondsLeft(seconds => {
        if (seconds <= 1) {
          load();
          return 0;
        }
        return seconds - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [request, load]);

  if (!request) return null;

  const respond = async kind => {
    if (busy) return;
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
      if (typeof onResponded === 'function') {
        onResponded(kind, request);
      }
      Alert.alert(
        kind === 'accept' ? 'Task accepted' : 'Request declined',
        response.message ||
          (kind === 'accept'
            ? 'The task is now assigned to you.'
            : 'The task has been offered to the next nearest member.'),
      );
    } catch (failure) {
      Alert.alert('Could not respond', failure.message || 'Please try again.');
      load();
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const openFull = () =>
    navigate ? navigate('AssignmentRequestScreen', { requestId: request.requestId }) : null;

  return (
    <View style={[styles.card, { backgroundColor: surface, borderColor: isDark ? '#0E7490' : primary }]}>
      <View style={styles.topRow}>
        <Icon name="navigate-circle" size={18} color={primary} />
        <Text style={[styles.title, { color: text }]} numberOfLines={1}>
          {request.taskTitle}
        </Text>
        <Text style={[styles.countdown, { color: secondsLeft <= 30 ? '#F59E0B' : primary }]}>
          {formatCountdown(secondsLeft)}
        </Text>
      </View>
      <Text style={[styles.meta, { color: muted }]} numberOfLines={1}>
        {request.groupName ? `${request.groupName} · ` : ''}
        {formatAssignmentDistance(request.distanceInMeters) || '—'} from you
        {request.isSimulatedLocation ? ' · SIMULATED' : ''}
      </Text>
      <View style={styles.actions}>
        <TouchableOpacity
          accessibilityRole="button"
          disabled={busy}
          onPress={() => respond('accept')}
          style={[styles.button, { backgroundColor: primary }, busy && styles.disabled]}
        >
          {busy ? <ActivityIndicator color="#FFFFFF" size="small" /> : null}
          <Text style={styles.acceptText}>Accept</Text>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          disabled={busy}
          onPress={() => respond('decline')}
          style={[styles.button, styles.decline, { borderColor: border }, busy && styles.disabled]}
        >
          <Text style={[styles.declineText, { color: '#DC2626' }]}>Decline</Text>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={openFull}
          style={[styles.button, styles.details, { borderColor: border }]}
        >
          <Text style={[styles.detailsText, { color: primary }]}>Details</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 4,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: 15, fontWeight: '800' },
  countdown: { fontSize: 16, fontWeight: '900', fontVariant: ['tabular-nums'] },
  meta: { fontSize: 12, marginTop: 4, marginLeft: 26 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  button: {
    minHeight: 40,
    borderRadius: 10,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  decline: { backgroundColor: 'transparent', borderWidth: 1, flex: 1 },
  details: { backgroundColor: 'transparent', borderWidth: 1, flex: 1 },
  acceptText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  declineText: { fontWeight: '700', fontSize: 13 },
  detailsText: { fontWeight: '700', fontSize: 13 },
  disabled: { opacity: 0.6 },
});

export default AssignmentOfferCard;