import React, { useEffect } from 'react';
import {
  ActivityIndicator,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons';

import { useTheme } from '../context/ThemeContext';
import { useLocation } from '../context/LocationContext';
import { openAppSettings } from '../services/backgroundLocation';
import { formatPktRelative } from '../utils/appTime';

// ============================================================
// BACKGROUND LOCATION CARD (Settings)
// ------------------------------------------------------------
// Shows whether the Android foreground service is ACTUALLY running, and gives
// the user the one control Android requires from them: "Allow all the time".
//
// The wording is deliberately honest. If Android stopped the service, or the
// permission is missing, or the last successful upload is old, this card says
// so - it never displays "tracking" just because JavaScript asked for it.
//
// Why it matters for the FYP: nearest-member assignment only considers members
// whose LastLocationUpdatedAt is within the last 5 minutes. When background
// tracking is off, the member silently drops out of the candidate list. This
// card is how the user finds that out before it happens.
// ============================================================
const BackgroundTrackingCard = () => {
  const { isDark, theme } = useTheme();
  const {
    trackingEnabled,
    background,
    refreshBackground,
    startBackgroundTracking,
    stopBackgroundTracking,
    requestBackgroundAccess,
  } = useLocation();

  // Refresh once when the card appears so the figures are not stale.
  useEffect(() => {
    refreshBackground?.();
  }, [refreshBackground]);

  const permission = background?.permission || {};
  const supported = background?.supported;
  const status = background?.status || 'idle';

  const granted = !!permission.background;
  const running = status === 'running';

  const label = (() => {
    if (!supported) return { text: 'Not available on this platform', tone: 'muted' };
    if (!trackingEnabled) return { text: 'Turned off in settings', tone: 'muted' };
    if (running) return { text: 'Tracking in the background', tone: 'good' };
    if (permission.permanentlyDenied)
      return { text: 'Blocked in Android settings', tone: 'bad' };
    if (!permission.foreground) return { text: 'Location permission missing', tone: 'bad' };
    if (!granted) return { text: 'Needs "Allow all the time"', tone: 'warn' };
    if (status === 'error')
      return { text: background?.error || 'Stopped by Android', tone: 'bad' };
    if (status === 'starting') return { text: 'Starting…', tone: 'muted' };
    if (status === 'stopped') return { text: 'Stopped', tone: 'warn' };

    return { text: 'Not running', tone: 'warn' };
  })();

  const toneColor = {
    good: '#2E7D32',
    warn: '#E68A00',
    bad: '#C62828',
    muted: isDark ? '#AAAAAA' : '#666666',
  }[label.tone];

  const cardBg = isDark ? '#2C2C2C' : '#FFFFFF';
  const textColor = isDark ? '#FFFFFF' : '#1A1A1A';

  return (
    <View style={[styles.card, { backgroundColor: cardBg }]}>
      <View style={styles.headerRow}>
        <Ionicons name="navigate-circle-outline" size={22} color={textColor} />
        <Text style={[styles.title, { color: textColor }]}>Background location</Text>
        {status === 'starting' ? <ActivityIndicator size="small" color={toneColor} /> : null}
      </View>

      <Text style={[styles.status, { color: toneColor }]}>{label.text}</Text>

      <Text style={[styles.body, { color: isDark ? '#CCCCCC' : '#555555' }]}>
        Nearest-member assignment only considers members whose location is newer
        than 5 minutes. With this on, your position keeps updating while the app
        is closed or the screen is locked, so you stay in the queue.
      </Text>

      {supported && trackingEnabled ? (
        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <Text style={[styles.metaLabel, { color: isDark ? '#999999' : '#777777' }]}>
              Last GPS fix
            </Text>
            <Text style={[styles.metaValue, { color: textColor }]}>
              {background?.lastFixAt ? formatPktRelative(background.lastFixAt) : '—'}
            </Text>
          </View>

          <View style={styles.metaItem}>
            <Text style={[styles.metaLabel, { color: isDark ? '#999999' : '#777777' }]}>
              Last upload
            </Text>
            <Text style={[styles.metaValue, { color: textColor }]}>
              {background?.lastUploadAt
                ? `${formatPktRelative(background.lastUploadAt)}${
                    background.lastUploadOk ? '' : ' (failed)'
                  }`
                : '—'}
            </Text>
          </View>
        </View>
      ) : null}

      {background?.error ? (
        <Text style={[styles.error, { color: '#C62828' }]}>{background.error}</Text>
      ) : null}

      {supported && trackingEnabled ? (
        <View style={styles.actions}>
          {!granted ? (
            <TouchableOpacity
              style={[styles.button, styles.primaryButton]}
              onPress={async () => {
                const result = await requestBackgroundAccess?.();

                if (result?.permanentlyDenied) {
                  // Android will not show a dialog again - send them to settings.
                  openAppSettings();
                }
              }}
            >
              <Text style={styles.primaryButtonText}>
                {permission.permanentlyDenied ? 'Open Android settings' : 'Allow all the time'}
              </Text>
            </TouchableOpacity>
          ) : null}

          {granted && !running ? (
            <TouchableOpacity
              style={[styles.button, styles.primaryButton]}
              onPress={() => startBackgroundTracking?.()}
            >
              <Text style={styles.primaryButtonText}>Start tracking now</Text>
            </TouchableOpacity>
          ) : null}

          {running ? (
            <TouchableOpacity
              style={[styles.button, { borderColor: '#C62828' }]}
              onPress={() => stopBackgroundTracking?.()}
            >
              <Text style={[styles.secondaryButtonText, { color: '#C62828' }]}>
                Stop background tracking
              </Text>
            </TouchableOpacity>
          ) : null}

          {permission.permanentlyDenied ? (
            <TouchableOpacity
              style={[styles.button, { borderColor: toneColor }]}
              onPress={openAppSettings}
            >
              <Text style={[styles.secondaryButtonText, { color: toneColor }]}>
                App permissions
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {!supported && Platform.OS !== 'android' ? (
        <Text style={[styles.body, { color: isDark ? '#AAAAAA' : '#666666' }]}>
          Continuous background tracking is an Android feature. iOS keeps the
          existing foreground behaviour.
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    padding: 16,
    marginHorizontal: 16,
    marginBottom: 14,
    elevation: 2,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 16, fontWeight: '700', flex: 1 },
  status: { fontSize: 14, fontWeight: '700', marginTop: 8 },
  body: { fontSize: 12.5, lineHeight: 18, marginTop: 8 },
  metaRow: { flexDirection: 'row', marginTop: 12, gap: 16 },
  metaItem: { flex: 1 },
  metaLabel: { fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.4 },
  metaValue: { fontSize: 13, fontWeight: '600', marginTop: 2 },
  error: { fontSize: 12, marginTop: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  button: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  primaryButton: { backgroundColor: '#000000' },
  primaryButtonText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  secondaryButtonText: { fontWeight: '700', fontSize: 13 },
});

export default BackgroundTrackingCard;