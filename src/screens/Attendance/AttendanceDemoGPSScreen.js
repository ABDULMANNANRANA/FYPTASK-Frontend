import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import Icon from '@react-native-vector-icons/ionicons';

import { useTheme } from '../../context/ThemeContext';
import { buildOsmMapHtml } from '../../services/osmMap';
import { formatCoordinates, formatDistance } from '../../services/location';
import { setPickedLocation } from '../../services/locationPicker';
import {
  demoInsidePosition,
  demoOutsidePosition,
  localDistanceToSession,
} from '../../services/attendance';

/**
 * Demo GPS — simulated location for FYP demonstrations.
 * ------------------------------------------------------
 * Follows the existing LocationDemoTripScreen pattern exactly:
 * buildOsmMapHtml(readOnly) + window.setUser injectJavaScript.
 *
 * Rules honoured here (spec §5):
 *  - clearly labelled DEMO MODE (banner + amber accents);
 *  - simulated coordinates only — the real device GPS is never read
 *    or modified by this screen;
 *  - the chosen position is handed back through the existing
 *    locationPicker store (source:'demo') and then goes through the
 *    NORMAL check-in workflow: details screen evaluates it against
 *    the server (mode:"Demo", identical Haversine validation) and
 *    the record is flagged IsDemoAttendance;
 *  - the server only accepts demo positions when
 *    Attendance:AllowDemoGps is enabled (development/demo config);
 *    this screen is only reachable when the API reports it allowed.
 */
const AttendanceDemoGPSScreen = ({ navigation, route }) => {
  const { theme, isDark } = useTheme();
  const session = route?.params?.session || {};
  const radius = Number(session.radiusMeters) || 200;
  const hasDestination =
    Number.isFinite(Number(session.latitude)) &&
    Number.isFinite(Number(session.longitude)) &&
    !(Number(session.latitude) === 0 && Number(session.longitude) === 0);

  const initialOutside = useMemo(
    () => (hasDestination ? demoOutsidePosition(session) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasDestination, session.latitude, session.longitude, radius],
  );
  const [simulated, setSimulated] = useState(initialOutside);
  const [mapReady, setMapReady] = useState(false);
  const webViewRef = useRef(null);

  const colors = {
    bg: theme.bg || (isDark ? '#1E1E1E' : '#B7C9DB'),
    card: theme.card || (isDark ? '#2C2C2C' : '#EDEDED'),
    text: theme.text || (isDark ? '#FFFFFF' : '#000000'),
    muted: isDark ? '#94A3B8' : '#475569',
    border: isDark ? '#334155' : '#CBD5E1',
    amber: '#B45309',
    amberBg: '#FEF3C7',
    primary: '#2563EB',
    success: '#047857',
    danger: '#DC2626',
  };

  const mapHtml = useMemo(
    () =>
      hasDestination && initialOutside
        ? buildOsmMapHtml({
            latitude: Number(session.latitude),
            longitude: Number(session.longitude),
            radius,
            userLatitude: initialOutside.latitude,
            userLongitude: initialOutside.longitude,
            readOnly: true,
          })
        : null,
    [hasDestination, initialOutside, radius, session.latitude, session.longitude],
  );

  useEffect(() => {
    if (!hasDestination) {
      Alert.alert('Demo GPS unavailable', 'This session does not have a valid location.', [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
    }
  }, [hasDestination, navigation]);

  useEffect(() => {
    if (!mapReady || !simulated) return;
    webViewRef.current?.injectJavaScript(
      `window.setUser && window.setUser(${simulated.latitude}, ${simulated.longitude}); window.fitBoth && window.fitBoth(); true;`,
    );
  }, [mapReady, simulated]);

  const distance = simulated ? localDistanceToSession(simulated, session) : null;
  const inside = distance != null && distance <= radius;

  const moveInside = useCallback(() => setSimulated(demoInsidePosition(session)), [session]);
  const moveOutside = useCallback(() => setSimulated(demoOutsidePosition(session)), [session]);
  const resetDemo = useCallback(() => setSimulated(initialOutside), [initialOutside]);

  const useThisPosition = () => {
    if (!simulated) return;
    // Same hand-off store LocationPickerScreen uses; source marks it as demo.
    setPickedLocation({
      latitude: Number(simulated.latitude),
      longitude: Number(simulated.longitude),
      accuracy: null,
      geofenceRadiusMeters: radius,
      geofenceEnabled: true,
      source: 'demo',
    });
    navigation.goBack();
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.bg} />
      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Go back" onPress={() => navigation.goBack()} style={styles.backButton}>
          <Icon name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: colors.text }]}>Demo GPS</Text>
        <View style={styles.backButton} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.demoBanner, { backgroundColor: colors.amberBg }]}>
          <Icon name="location-outline" size={20} color={colors.amber} />
          <Text style={[styles.demoBannerText, { color: colors.amber }]}>
            DEMO MODE — simulated location for demonstrations. This does not change your real GPS
            and is recorded separately from genuine attendance.
          </Text>
        </View>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.sessionTitle, { color: colors.text }]} numberOfLines={1}>
            {session.title || 'Attendance session'}
          </Text>
          <Text style={[styles.line, { color: colors.muted }]}>
            {session.locationName} · radius {radius} m
          </Text>
          <Text style={[styles.line, { color: colors.muted }]}>
            Destination: {formatCoordinates(session.latitude, session.longitude)}
          </Text>

          <View style={styles.mapWrap}>
            {mapHtml ? (
              <WebView
                ref={webViewRef}
                originWhitelist={['*']}
                source={{ html: mapHtml }}
                style={styles.map}
                javaScriptEnabled
                domStorageEnabled
                onLoadEnd={() => setMapReady(true)}
              />
            ) : (
              <ActivityPlaceholder color={colors.muted} />
            )}
          </View>

          <View style={styles.statusRow}>
            <View
              style={[
                styles.statusPill,
                { backgroundColor: inside ? '#DCFCE7' : '#FEE2E2' },
              ]}
            >
              <Text style={[styles.statusPillText, { color: inside ? colors.success : colors.danger }]}>
                {inside ? 'Inside Attendance Area' : 'Outside Radius'}
              </Text>
            </View>
            <Text style={[styles.distanceText, { color: colors.text }]}>
              {distance == null ? '—' : formatDistance(distance)} away
            </Text>
          </View>

          <Text style={[styles.coordsLabel, { color: colors.muted }]}>SIMULATED COORDINATES (DEMO)</Text>
          <Text style={[styles.coordsText, { color: colors.text }]}>
            {simulated ? formatCoordinates(simulated.latitude, simulated.longitude) : '—'}
          </Text>
          <Text style={[styles.line, { color: colors.muted }]}>
            {inside
              ? 'You are inside the attendance area. You can check in now (in Demo mode).'
              : 'You are outside the attendance area. Please reach the specified location to check in.'}
          </Text>

          <View style={styles.buttonRow}>
            <TouchableOpacity
              onPress={moveInside}
              style={[styles.demoButton, { backgroundColor: colors.success }]}
              accessibilityRole="button"
              testID="demo-move-inside"
            >
              <Icon name="checkmark-circle-outline" size={18} color="#FFFFFF" />
              <Text style={styles.demoButtonText}>MOVE INTO RADIUS</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={moveOutside}
              style={[styles.demoButton, { backgroundColor: colors.danger }]}
              accessibilityRole="button"
              testID="demo-move-outside"
            >
              <Icon name="log-out-outline" size={18} color="#FFFFFF" />
              <Text style={styles.demoButtonText}>MOVE OUTSIDE RADIUS</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            onPress={resetDemo}
            style={[styles.ghostButton, { borderColor: colors.border }]}
            accessibilityRole="button"
            testID="demo-reset"
          >
            <Icon name="refresh-outline" size={17} color={colors.text} />
            <Text style={[styles.ghostButtonText, { color: colors.text }]}>RESET DEMO LOCATION</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={useThisPosition}
            disabled={!simulated}
            style={[styles.useButton, { backgroundColor: colors.primary, opacity: simulated ? 1 : 0.5 }]}
            accessibilityRole="button"
            testID="demo-use-position"
          >
            <Icon name="checkmark-circle-outline" size={19} color="#FFFFFF" />
            <Text style={styles.useButtonText}>USE THIS DEMO POSITION</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const ActivityPlaceholder = ({ color }) => (
  <View style={styles.mapPlaceholder}>
    <Text style={{ color }}>Map unavailable — coordinates still work for the demo.</Text>
  </View>
);

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10 },
  backButton: { width: 40, height: 40, alignItems: 'flex-start', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 18, fontWeight: '800' },
  content: { paddingHorizontal: 16, paddingBottom: 26 },
  demoBanner: {
    flexDirection: 'row', gap: 9, alignItems: 'flex-start',
    borderRadius: 12, padding: 12, marginBottom: 12,
  },
  demoBannerText: { flex: 1, fontSize: 12.5, fontWeight: '800', lineHeight: 17 },
  card: { borderWidth: 1, borderRadius: 16, padding: 14 },
  sessionTitle: { fontSize: 16, fontWeight: '800' },
  line: { fontSize: 13, marginTop: 4 },
  mapWrap: { height: 290, overflow: 'hidden', borderRadius: 14, backgroundColor: '#E2E8F0', marginTop: 13 },
  map: { flex: 1 },
  mapPlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  statusRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 13 },
  statusPill: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999 },
  statusPillText: { fontSize: 12, fontWeight: '800' },
  distanceText: { fontSize: 14, fontWeight: '800' },
  coordsLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.6, marginTop: 14 },
  coordsText: { fontSize: 15, fontWeight: '800', marginTop: 3 },
  buttonRow: { flexDirection: 'row', gap: 10, marginTop: 16 },
  demoButton: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
    minHeight: 48, borderRadius: 12, paddingHorizontal: 8,
  },
  demoButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800', textAlign: 'center' },
  ghostButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    minHeight: 46, borderRadius: 12, borderWidth: 1, marginTop: 10,
  },
  ghostButtonText: { fontSize: 13, fontWeight: '800' },
  useButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    minHeight: 52, borderRadius: 13, marginTop: 12,
  },
  useButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800', letterSpacing: 0.4 },
});

export default AttendanceDemoGPSScreen;
