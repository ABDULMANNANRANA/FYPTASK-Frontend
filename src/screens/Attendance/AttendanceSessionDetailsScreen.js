import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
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
import { takePickedLocation } from '../../services/locationPicker';
import {
  PERMISSION_BLOCKED,
  PERMISSION_GRANTED,
  clearPositionWatch,
  formatCoordinates,
  formatDistance,
  getReliablePosition,
  haversineMeters,
  openAppSettings,
  requestLocationPermission,
  watchPosition,
} from '../../services/location';
import {
  cancelAttendanceSession,
  checkInAttendance,
  checkOutAttendance,
  evaluateAttendanceLocation,
  getAttendanceSession,
  postAttendanceLocationUpdate,
  elapsedMinutesSince,
  formatAttendanceDate,
  formatClockTime,
  formatDurationMinutes,
  formatWallTime,
  localDistanceToSession,
  parseAttendanceUtc,
  statusMeta,
} from '../../services/attendance';

/**
 * Attendance session details — the student's check-in/check-out screen
 * (and the administrator's session overview).
 *
 * Flow mirrors Group Arrival's proven pattern: the phone sends GPS
 * coordinates only; the server recomputes distance, checks the radius
 * and the session window, stamps its own time, and decides. The local
 * distance/evaluate calls here are instant feedback previews ONLY.
 *
 * Demo GPS: if the server reports demoGpsAllowed, a Demo GPS button
 * opens AttendanceDemoGPSScreen; the simulated position returns via
 * the existing locationPicker hand-off (source:'demo') and then uses
 * the identical evaluate → check-in calls with mode:'Demo'.
 *
 * Auto check-out: while checked in (real GPS mode), fixes are watched
 * in the foreground and posted (throttled, like group arrival). The
 * server confirms an exit only after 3 consecutive outside fixes.
 * When the app is closed/backgrounded no platform here delivers GPS,
 * so the screen says so plainly and manual Check Out remains — that
 * limitation is surfaced to the user, never hidden.
 */
const AttendanceSessionDetailsScreen = ({ navigation, route }) => {
  const { theme, isDark } = useTheme();
  const sessionId = route?.params?.sessionId ?? route?.params?.session?.id ?? null;

  const colors = {
    bg: theme.bg || (isDark ? '#1E1E1E' : '#B7C9DB'),
    card: theme.card || (isDark ? '#2C2C2C' : '#EDEDED'),
    text: theme.text || (isDark ? '#FFFFFF' : '#000000'),
    muted: isDark ? '#94A3B8' : '#475569',
    border: isDark ? '#334155' : '#CBD5E1',
    primary: '#2563EB',
    success: '#047857',
    danger: '#DC2626',
    amber: '#B45309',
    amberBg: '#FEF3C7',
  };

  const [session, setSession] = useState(null);
  const [myRecord, setMyRecord] = useState(null);
  const [canManage, setCanManage] = useState(false);
  const [demoGpsAllowed, setDemoGpsAllowed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [working, setWorking] = useState('');
  const [liveFix, setLiveFix] = useState(null);
  const [demoFix, setDemoFix] = useState(null);
  const [evaluation, setEvaluation] = useState(null); // {canCheckIn, mode, fix, message, distanceMeters}
  const [evaluating, setEvaluating] = useState(false);
  const [nowTick, setNowTick] = useState(Date.now());

  const watchRef = useRef({ id: null, lastSentAt: 0, lastPos: null, inFlight: false, stopped: false });
  const sentDemoKeyRef = useRef('');

  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const load = useCallback(async () => {
    if (!sessionId) {
      setError('No attendance session was selected.');
      setLoading(false);
      return;
    }
    try {
      setError('');
      const response = await getAttendanceSession(sessionId);
      if (!response?.data?.session) throw new Error('This attendance session could not be loaded.');
      setSession(response.data.session);
      setMyRecord(response.data.myRecord || null);
      setCanManage(Boolean(response.data.canManage));
      setDemoGpsAllowed(Boolean(response.data.demoGpsAllowed));
      if (response.data.myRecord?.checkInTime) {
        setEvaluation(null);
      }
    } catch (failure) {
      setError(failure.message || 'This attendance session could not be loaded.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [sessionId]);

  // Focus: reload + collect a demo position handed back by the demo screen.
  useFocusEffect(
    useCallback(() => {
      const picked = takePickedLocation();
      if (picked && picked.source === 'demo') {
        setDemoFix({
          latitude: Number(picked.latitude),
          longitude: Number(picked.longitude),
          accuracy: null,
        });
      }
      load();
    }, [load]),
  );

  const runEvaluation = useCallback(
    async (fix, mode) => {
      if (!session || !fix) return null;
      setEvaluating(true);
      try {
        const response = await evaluateAttendanceLocation(session.id, fix, mode);
        const data = response?.data || {};
        const result = {
          canCheckIn: Boolean(data.canCheckIn),
          isInside: Boolean(data.isInside),
          distanceMeters:
            typeof data.distanceMeters === 'number' ? data.distanceMeters : localDistanceToSession(fix, session),
          message: data.message || '',
          reasonCode: data.reasonCode || '',
          mode,
          fix,
        };
        setEvaluation(result);
        return result;
      } catch (failure) {
        Alert.alert('Location check failed', failure.message || 'Could not verify your location. Check your connection and try again.');
        return null;
      } finally {
        setEvaluating(false);
      }
    },
    [session],
  );

  // A demo position arriving from the demo screen is evaluated immediately,
  // through the same server call a real fix uses.
  useEffect(() => {
    if (demoFix && session && !myRecord?.checkInTime) {
      runEvaluation(demoFix, 'Demo');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoFix, session?.id]);

  // If the location was checked before the session start, re-verify
  // automatically once the start time passes (nowTick refreshes every
  // 30 s) so the panel message updates without tapping again.
  const autoReevaluatedRef = useRef('');
  useEffect(() => {
    if (!evaluation || evaluation.reasonCode !== 'before-start' || !session?.startAtUtc) return;
    const startMs = parseAttendanceUtc(session.startAtUtc).getTime();
    if (!Number.isFinite(startMs) || Date.now() < startMs) return;
    const key = `${session.id}:${evaluation.fix?.latitude},${evaluation.fix?.longitude}`;
    if (autoReevaluatedRef.current === key) return;
    autoReevaluatedRef.current = key;
    runEvaluation(evaluation.fix, evaluation.mode);
  }, [nowTick, evaluation, session?.startAtUtc, session?.id, runEvaluation]);

  const activeFix = demoFix || liveFix;
  const activeMode = demoFix ? 'Demo' : 'Real';

  const handleCheckMyLocation = async () => {
    if (working) return;
    setWorking('location');
    try {
      const permission = await requestLocationPermission();
      if (permission !== PERMISSION_GRANTED) {
        if (permission === PERMISSION_BLOCKED) {
          Alert.alert(
            'Location permission needed',
            'Location permission is blocked. Enable it in app Settings so we can verify you are at the attendance location.',
            [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Open Settings', onPress: openAppSettings },
            ],
          );
        } else {
          Alert.alert('Location permission needed', 'Please allow location permission to check in with GPS — or use Demo GPS if your supervisor enabled it for a demonstration.');
        }
        return;
      }
      const fix = await getReliablePosition();
      setLiveFix(fix);
      setDemoFix(null);
      await runEvaluation(fix, 'Real');
    } catch (failure) {
      Alert.alert('Location unavailable', failure.message || 'Could not read your GPS location. Is GPS turned on?');
    } finally {
      setWorking('');
    }
  };

  const handleCheckIn = async () => {
    if (!session || !activeFix || working) return;
    setWorking('checkin');
    try {
      const response = await checkInAttendance(session.id, activeFix, activeMode);
      const modeLabel = activeMode === 'Demo' ? ' (Demo GPS)' : '';
      Alert.alert(
        'Checked in',
        `${response?.message || 'You are inside the attendance area. You can check in now.'}${modeLabel}`,
      );
      setEvaluation(null);
      await load();
    } catch (failure) {
      Alert.alert('Check-in rejected', failure.message || 'Check-in was rejected. Please reach the specified location and try again.');
    } finally {
      setWorking('');
    }
  };

  const doCheckOut = async () => {
    if (!session || working) return;
    setWorking('checkout');
    try {
      // Best-effort position for the record; manual check-out must still
      // work when GPS is unavailable (app may have been closed at the venue).
      let fix = null;
      try {
        const permission = await requestLocationPermission();
        if (permission === PERMISSION_GRANTED) {
          fix = await getReliablePosition();
        }
      } catch {
        fix = null;
      }
      const response = await checkOutAttendance(session.id, fix, 'Real');
      Alert.alert('Checked out', response?.message || 'Checked out successfully.');
      await load();
    } catch (failure) {
      Alert.alert('Could not check out', failure.message || 'Please try again.');
    } finally {
      setWorking('');
    }
  };

  const handleCheckOut = () => {
    Alert.alert(
      'Check out?',
      'Your check-out time will be recorded now. If you come back inside the area later, check in again is not possible for this session — only check out when you are really leaving.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'CHECK OUT', style: 'destructive', onPress: doCheckOut },
      ],
    );
  };

  const handleCancelSession = () => {
    Alert.alert(
      'Cancel this session?',
      'Members will be notified and attendance for this session will no longer count.',
      [
        { text: 'Keep session', style: 'cancel' },
        {
          text: 'CANCEL SESSION',
          style: 'destructive',
          onPress: async () => {
            try {
              await cancelAttendanceSession(session.id);
              Alert.alert('Session cancelled', 'Members have been notified.');
              load();
            } catch (failure) {
              Alert.alert('Could not cancel', failure.message || 'Please try again.');
            }
          },
        },
      ],
    );
  };

  // ---- live monitoring while checked in (real GPS, foreground) ----
  const checkedIn = Boolean(myRecord?.checkInTime && !myRecord?.checkOutTime);
  const useDemoMonitoring = Boolean(checkedIn && myRecord?.isDemoCheckIn);

  useEffect(() => {
    if (!checkedIn || useDemoMonitoring || !session) return undefined;
    const watcher = watchRef.current;
    watcher.stopped = false;
    watcher.lastSentAt = 0;
    watcher.lastPos = null;

    const send = async fix => {
      if (watcher.stopped || watcher.inFlight) return;
      const now = Date.now();
      const moved = watcher.lastPos
        ? haversineMeters(watcher.lastPos.latitude, watcher.lastPos.longitude, fix.latitude, fix.longitude)
        : Infinity;
      if (now - watcher.lastSentAt < 30000 && moved < 100) return;
      watcher.inFlight = true;
      watcher.lastSentAt = now;
      watcher.lastPos = fix;
      try {
        const response = await postAttendanceLocationUpdate(session.id, fix, 'Real');
        if (response?.data?.autoCheckedOut) {
          watcher.stopped = true;
          if (watcher.id != null) clearPositionWatch(watcher.id);
          watcher.id = null;
          Alert.alert('Automatically checked out', response.message || 'You left the attendance area and were checked out.');
          load();
        }
      } catch {
        // Offline/flaky GPS: next fix retries on the normal schedule.
      } finally {
        watcher.inFlight = false;
      }
    };

    watcher.id = watchPosition(
      position => {
        if (position?.coords) {
          send({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracy: position.coords.accuracy,
          });
        }
      },
      () => {},
    );
    return () => {
      watcher.stopped = true;
      if (watcher.id != null) clearPositionWatch(watcher.id);
      watcher.id = null;
    };
  }, [checkedIn, useDemoMonitoring, session?.id, load]);

  // Demo monitoring: each new demo position is one location update.
  useEffect(() => {
    if (!checkedIn || !useDemoMonitoring || !demoFix || !session) return;
    const key = `${demoFix.latitude},${demoFix.longitude}`;
    if (sentDemoKeyRef.current === key) return;
    sentDemoKeyRef.current = key;
    (async () => {
      try {
        const response = await postAttendanceLocationUpdate(session.id, demoFix, 'Demo');
        if (response?.data?.autoCheckedOut) {
          Alert.alert('Automatically checked out', response.message || 'You left the attendance area and were checked out.');
          load();
        }
      } catch {
        // The demo screen can be reopened to try again.
      }
    })();
  }, [checkedIn, useDemoMonitoring, demoFix, session, load]);

  const localDistance = activeFix && session ? localDistanceToSession(activeFix, session) : null;
  const shownDistance =
    evaluation && evaluation.fix === activeFix && typeof evaluation.distanceMeters === 'number'
      ? evaluation.distanceMeters
      : localDistance;
  const insideNow = shownDistance != null && Number(session?.radiusMeters) > 0 && shownDistance <= Number(session.radiusMeters);
  const poorAccuracy =
    activeMode === 'Real' && activeFix?.accuracy > 0 && Number(session?.radiusMeters) > 0
      ? Number(activeFix.accuracy) > Number(session.radiusMeters)
      : false;
  // Check-In enables as soon as the SERVER has verified this fix is INSIDE
  // the radius. Session-time enforcement stays on the server: tapping
  // before the start time still calls check-in, and the server rejects it
  // with a clear message — instead of leaving the button silently disabled
  // whenever the location was checked before the session started.
  const hardBlockedReasons = ['cancelled', 'not-eligible', 'already-checked-in', 'after-end'];
  const locationVerifiedInside = Boolean(
    evaluation &&
      evaluation.mode === activeMode &&
      evaluation.isInside &&
      !hardBlockedReasons.includes(evaluation.reasonCode),
  );
  const canPressCheckIn = Boolean(locationVerifiedInside && !working);
  const beforeStart = evaluation?.reasonCode === 'before-start';
  const fixMessage = beforeStart
    ? insideNow
      ? `You are inside the attendance area. This session starts at ${formatWallTime(session?.startTime)}. You can tap Check In at the start time — the server rejects check-in before start.`
      : `You are outside the attendance area. Please reach the specified location. This session starts at ${formatWallTime(session?.startTime)}.`
    : evaluation?.message ||
      (insideNow
        ? 'You are inside the attendance area. You can check in now.'
        : 'You are outside the attendance area. Please reach the specified location to check in.');
  const fixMessageColor = beforeStart ? colors.amber : insideNow ? colors.success : colors.danger;

  if (loading && !session) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={{ color: colors.muted, marginTop: 10 }}>Loading attendance session…</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (error && !session) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]}>
        <View style={styles.center}>
          <Icon name="alert-circle-outline" size={42} color={colors.danger} />
          <Text style={[styles.errorText, { color: colors.text }]}>{error}</Text>
          <TouchableOpacity onPress={() => { setLoading(true); load(); }} style={[styles.retryButton, { backgroundColor: colors.primary }]}>
            <Text style={styles.retryText}>RETRY</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const meta = statusMeta(myRecord?.attendanceStatus || session?.status);
  const elapsed = myRecord?.checkInTime && !myRecord?.checkOutTime
    ? elapsedMinutesSince(myRecord.checkInTime)
    : null;
  void nowTick;

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.bg} />
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Go back" onPress={() => navigation.goBack()} style={styles.backButton}>
          <Icon name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
          {session?.title || 'Attendance Session'}
        </Text>
        <View style={styles.backButton} />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
      >
        {/* Session facts */}
        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <View style={styles.titleRow}>
            <Text style={[styles.sessionTitle, { color: colors.text }]} numberOfLines={2}>{session?.title}</Text>
            <View style={[styles.pill, { backgroundColor: meta.bg }]}>
              <Text style={[styles.pillText, { color: meta.fg }]}>
                {myRecord?.attendanceStatus || session?.status}
              </Text>
            </View>
          </View>
          <DetailLine label="Group" value={session?.groupName || '—'} colors={colors} />
          <DetailLine label="Location" value={session?.locationName || '—'} colors={colors} />
          <DetailLine label="Coordinates" value={formatCoordinates(session?.latitude, session?.longitude)} colors={colors} />
          <DetailLine label="Date" value={formatAttendanceDate(session?.attendanceDate)} colors={colors} />
          <DetailLine
            label="Time"
            value={`${formatWallTime(session?.startTime)} – ${formatWallTime(session?.endTime)}`}
            colors={colors}
          />
          <DetailLine label="Radius" value={`${session?.radiusMeters} meters`} colors={colors} />
          <DetailLine
            label="Grace periods"
            value={`Late ${session?.lateGraceMinutes ?? 0}m · Early departure ${session?.earlyDepartureGraceMinutes ?? 0}m`}
            colors={colors}
          />
          <View style={styles.badgesRow}>
            {Boolean(myRecord?.isLate) && <Badge text="LATE" bg="#FEF3C7" fg="#B45309" />}
            {Boolean(myRecord?.leftEarly) && <Badge text="LEFT EARLY" bg="#FFEDD5" fg="#C2410C" />}
            {Boolean(myRecord?.isDemoAttendance) && <Badge text="DEMO GPS" bg={colors.amberBg} fg={colors.amber} />}
            {myRecord?.checkOutSource === 'Auto' && <Badge text="AUTO CHECK-OUT" bg="#E0F2FE" fg="#0369A1" />}
          </View>
        </View>

        {/* Checked-in / checked-out state */}
        {myRecord?.checkInTime && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Your attendance</Text>
            <DetailLine label="Check-in" value={`${formatClockTime(myRecord.checkInTime)}${myRecord.isDemoCheckIn ? ' (Demo GPS)' : ''}`} colors={colors} />
            {myRecord.checkOutTime ? (
              <>
                <DetailLine label="Check-out" value={`${formatClockTime(myRecord.checkOutTime)}${myRecord.isDemoCheckOut ? ' (Demo GPS)' : ''}`} colors={colors} />
                <DetailLine label="Time spent" value={formatDurationMinutes(myRecord.totalDurationMinutes)} colors={colors} />
                <DetailLine label="Status" value={myRecord.attendanceStatus} colors={colors} />
              </>
            ) : (
              <>
                <DetailLine label="Time spent so far" value={formatDurationMinutes(elapsed)} colors={colors} />
                <Text style={[styles.note, { color: colors.muted }]}>
                  {useDemoMonitoring
                    ? 'Demo GPS check-in: use Demo GPS again to send a new simulated position, or check out manually below.'
                    : 'While this screen is open, your location is checked periodically. Leaving the area is confirmed after 3 outside readings and then you are checked out automatically at the time you first left. Automatic detection needs the app open (platform background limits apply) — if you closed the app, use Check Out when you leave.'}
                </Text>
                <TouchableOpacity
                  onPress={handleCheckOut}
                  disabled={working === 'checkout'}
                  style={[styles.dangerButton, { opacity: working === 'checkout' ? 0.6 : 1 }]}
                >
                  {working === 'checkout' ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <>
                      <Icon name="log-out-outline" size={19} color="#FFFFFF" />
                      <Text style={styles.dangerButtonText}>CHECK OUT</Text>
                    </>
                  )}
                </TouchableOpacity>
              </>
            )}
          </View>
        )}

        {/* Not checked in yet: location verification + check-in */}
        {!myRecord?.checkInTime && myRecord && session?.status !== 'Cancelled' && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Check in with GPS</Text>
            <Text style={[styles.note, { color: colors.muted }]}>
              {session?.status === 'Scheduled'
                ? 'This session has not started yet. You can check your location now, and check in once it begins.'
                : session?.status === 'Completed'
                  ? 'This session has ended. Check-in is closed.'
                  : 'Your phone sends its GPS coordinates. The server measures the distance to the attendance location and decides.'}
            </Text>

            {activeFix && (
              <View style={[styles.fixPanel, { borderColor: colors.border }]}>
                <View style={styles.fixModeRow}>
                  {activeMode === 'Demo' ? (
                    <Badge text="DEMO MODE" bg={colors.amberBg} fg={colors.amber} />
                  ) : (
                    <Badge text="REAL GPS" bg="#DCFCE7" fg={colors.success} />
                  )}
                  <Text style={[styles.fixCoords, { color: colors.text }]}>
                    {formatCoordinates(activeFix.latitude, activeFix.longitude)}
                  </Text>
                </View>
                {activeMode === 'Real' && typeof activeFix.accuracy === 'number' && activeFix.accuracy > 0 && (
                  <Text style={[styles.note, { color: poorAccuracy ? colors.danger : colors.muted }]}>
                    GPS accuracy ±{Math.round(activeFix.accuracy)} m
                    {poorAccuracy ? ' — accuracy is poor for this radius. Step outside or near a window and check again; the server still decides from the fix.' : ''}
                  </Text>
                )}
                <Text style={[styles.note, { color: colors.text, fontWeight: '700' }]}>
                  {shownDistance == null
                    ? 'Distance: —'
                    : `${formatDistance(shownDistance)} from ${session.locationName} (allowed ${session.radiusMeters} m)`}
                </Text>
                <Text style={[styles.note, { color: fixMessageColor, fontWeight: '800' }]}>
                  {fixMessage}
                </Text>
              </View>
            )}

            <View style={styles.actionRow}>
              <TouchableOpacity
                onPress={handleCheckMyLocation}
                disabled={working === 'location' || evaluating}
                style={[styles.secondaryButton, { borderColor: colors.primary }]}
              >
                {working === 'location' || evaluating ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Icon name="navigate-outline" size={18} color={colors.primary} />
                )}
                <Text style={[styles.secondaryButtonText, { color: colors.primary }]}>CHECK MY LOCATION</Text>
              </TouchableOpacity>
              {demoGpsAllowed && (
                <TouchableOpacity
                  onPress={() => navigation.navigate('AttendanceDemoGPS', { session })}
                  style={[styles.demoButton, { backgroundColor: colors.amberBg, borderColor: colors.amber }]}
                >
                  <Icon name="location-outline" size={18} color={colors.amber} />
                  <Text style={[styles.demoButtonText, { color: colors.amber }]}>DEMO GPS</Text>
                </TouchableOpacity>
              )}
            </View>

            <TouchableOpacity
              onPress={handleCheckIn}
              disabled={!canPressCheckIn}
              style={[
                styles.primaryButton,
                { backgroundColor: colors.success, opacity: canPressCheckIn ? 1 : 0.45 },
              ]}
            >
              {working === 'checkin' ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <>
                  <Icon name="checkmark-circle-outline" size={19} color="#FFFFFF" />
                  <Text style={styles.primaryButtonText}>
                    CHECK IN{activeMode === 'Demo' ? ' (DEMO)' : ''}
                  </Text>
                </>
              )}
            </TouchableOpacity>
            {!canPressCheckIn && (
              <Text style={[styles.note, { color: colors.muted }]}>
                Check-In enables once the server confirms you are inside the {session?.radiusMeters} m radius. Tap CHECK MY LOCATION when you reach the place.
              </Text>
            )}
            {canPressCheckIn && beforeStart && (
              <Text style={[styles.note, { color: colors.amber, fontWeight: '700' }]}>
                Location verified inside ✓ — this session starts at {formatWallTime(session?.startTime)}. The server accepts check-in only from the start time.
              </Text>
            )}
          </View>
        )}

        {!myRecord && !canManage && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.note, { color: colors.muted }]}>
              You are not on the attendance list for this session.
            </Text>
          </View>
        )}

        {/* Administrator actions */}
        {canManage && (
          <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Administrator</Text>
            <TouchableOpacity
              onPress={() => navigation.navigate('AttendanceDashboard', { sessionId: session.id, sessionTitle: session.title })}
              style={[styles.primaryButton, { backgroundColor: colors.primary }]}
            >
              <Icon name="clipboard-outline" size={19} color="#FFFFFF" />
              <Text style={styles.primaryButtonText}>VIEW ATTENDANCE DASHBOARD</Text>
            </TouchableOpacity>
            {session.status !== 'Completed' && session.status !== 'Cancelled' && (
              <>
                <TouchableOpacity
                  onPress={() => navigation.navigate('CreateAttendanceSession', { groupId: session.groupId, groupName: session.groupName, session })}
                  style={[styles.secondaryButton, { borderColor: colors.primary, marginTop: 10 }]}
                >
                  <Icon name="create-outline" size={18} color={colors.primary} />
                  <Text style={[styles.secondaryButtonText, { color: colors.primary }]}>EDIT SESSION</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleCancelSession}
                  style={[styles.secondaryButton, { borderColor: colors.danger, marginTop: 10 }]}
                >
                  <Icon name="close-circle-outline" size={18} color={colors.danger} />
                  <Text style={[styles.secondaryButtonText, { color: colors.danger }]}>CANCEL SESSION</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const DetailLine = ({ label, value, colors }) => (
  <View style={styles.detailRow}>
    <Text style={[styles.detailLabel, { color: colors.muted }]}>{label}</Text>
    <Text style={[styles.detailValue, { color: colors.text }]} numberOfLines={2}>{value}</Text>
  </View>
);

const Badge = ({ text, bg, fg }) => (
  <View style={[styles.badge, { backgroundColor: bg }]}>
    <Text style={[styles.badgeText, { color: fg }]}>{text}</Text>
  </View>
);

const styles = StyleSheet.create({
  safe: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  errorText: { fontSize: 15, fontWeight: '700', textAlign: 'center', marginVertical: 10 },
  retryButton: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 },
  retryText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10 },
  backButton: { width: 40, height: 40, alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '800' },
  content: { paddingHorizontal: 16, paddingBottom: 28 },
  card: { borderWidth: 1, borderRadius: 16, padding: 14, marginBottom: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 8 },
  sessionTitle: { flex: 1, fontSize: 17, fontWeight: '800' },
  pill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  pillText: { fontSize: 11.5, fontWeight: '800' },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 14, paddingVertical: 4 },
  detailLabel: { fontSize: 13 },
  detailValue: { fontSize: 13.5, fontWeight: '700', flexShrink: 1, textAlign: 'right' },
  badgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 8 },
  badge: { paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  badgeText: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.3 },
  sectionTitle: { fontSize: 15.5, fontWeight: '800', marginBottom: 9 },
  note: { fontSize: 12.5, lineHeight: 18, marginTop: 8 },
  fixPanel: { borderWidth: 1, borderRadius: 12, padding: 11, marginTop: 12 },
  fixModeRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  fixCoords: { fontSize: 13, fontWeight: '800' },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  primaryButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    minHeight: 50, borderRadius: 13, marginTop: 12, paddingHorizontal: 12,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '800', letterSpacing: 0.3, textAlign: 'center' },
  secondaryButton: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
    minHeight: 48, borderRadius: 12, borderWidth: 1.4, paddingHorizontal: 10,
  },
  secondaryButtonText: { fontSize: 12.5, fontWeight: '800', textAlign: 'center' },
  demoButton: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
    minHeight: 48, borderRadius: 12, borderWidth: 1.4, paddingHorizontal: 10,
  },
  demoButtonText: { fontSize: 12.5, fontWeight: '800' },
  dangerButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    minHeight: 50, borderRadius: 13, backgroundColor: '#DC2626', marginTop: 14,
  },
  dangerButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800', letterSpacing: 0.4 },
});

export default AttendanceSessionDetailsScreen;
