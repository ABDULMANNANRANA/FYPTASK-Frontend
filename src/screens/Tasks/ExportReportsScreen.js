import { pktNowWall } from '../../utils/appTime';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import DateTimePicker from '@react-native-community/datetimepicker';
import Icon from '@react-native-vector-icons/ionicons';
import { WebView } from 'react-native-webview';
import ReactNativeBlobUtil from 'react-native-blob-util';
import RNShare from 'react-native-share';

import { useTheme } from '../../context/ThemeContext';
import {
  buildReportHtml,
  buildReportPdfString,
  fetchGroupReport,
  fetchPersonalReport,
  fetchUserGroups,
  toDateString,
} from '../../services/taskReportsApi';

const STATUS_OPTIONS = ['All', 'Pending', 'Done', 'Snoozed', 'Cancelled', 'Expired'];

const ExportReportsScreen = ({ navigation }) => {
  const { theme, isDark } = useTheme();

  const [reportType, setReportType] = useState('personal');
  const [groups, setGroups] = useState([]);
  const [selectedGroupId, setSelectedGroupId] = useState(null);
  const [loadingGroups, setLoadingGroups] = useState(false);

  const [startDate, setStartDate] = useState(() => {
    const d = pktNowWall();
    d.setDate(d.getDate() - 30);
    return d;
  });
  const [endDate, setEndDate] = useState(() => pktNowWall());
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);

  const [statusFilter, setStatusFilter] = useState('All');
  const [generating, setGenerating] = useState(false);
  const [report, setReport] = useState(null);
  const [reportHtml, setReportHtml] = useState('');
  const [reportPdfString, setReportPdfString] = useState('');
  const [reportFilePath, setReportFilePath] = useState(null);
  const [previewVisible, setPreviewVisible] = useState(false);

  useEffect(() => {
    if (reportType !== 'group' || groups.length > 0) return;

    let mounted = true;
    const loadGroups = async () => {
      try {
        setLoadingGroups(true);
        const res = await fetchUserGroups();
        const list = Array.isArray(res?.data)
          ? res.data
          : Array.isArray(res)
          ? res
          : [];
        if (mounted) {
          setGroups(list);
          if (list.length > 0 && selectedGroupId == null) {
            setSelectedGroupId(list[0].id ?? list[0].groupId);
          }
        }
      } catch (err) {
        if (mounted) {
          Alert.alert('Error', err?.message || 'Failed to load groups.');
        }
      } finally {
        if (mounted) setLoadingGroups(false);
      }
    };
    loadGroups();
    return () => {
      mounted = false;
    };
  }, [reportType, groups.length, selectedGroupId]);

  const handleGenerate = async () => {
    if (endDate < startDate) {
      Alert.alert(
        'Invalid Date Range',
        'End date cannot be earlier than start date.',
      );
      return;
    }

    if (reportType === 'group' && !selectedGroupId) {
      Alert.alert('Select a Group', 'Please select a group for the report.');
      return;
    }

    try {
      setGenerating(true);
      setReport(null);
      setReportHtml('');
      setReportPdfString('');
      setReportFilePath(null);

      const res =
        reportType === 'personal'
          ? await fetchPersonalReport({
              startDate,
              endDate,
              status: statusFilter,
            })
          : await fetchGroupReport({
              groupId: selectedGroupId,
              startDate,
              endDate,
              status: statusFilter,
            });

      const tasks = Array.isArray(res?.tasks) ? res.tasks : [];
      if (tasks.length === 0) {
        Alert.alert(
          'No Tasks Found',
          reportType === 'personal'
            ? 'No personal tasks found for the selected date range.'
            : 'No group tasks found for the selected date range.',
        );
        return;
      }

      const html = buildReportHtml(res);
      const pdfString = buildReportPdfString(res);
      setReport(res);
      setReportHtml(html);
      setReportPdfString(pdfString);

      // Write a real PDF 1.4 file locally (selectable text, A4, multi-page).
      const sanitize = str =>
        String(str || 'Group').replace(/[^a-zA-Z0-9_-]/g, '_');
      const selectedGroupObj = groups.find(
        g => (g.id ?? g.groupId) === selectedGroupId,
      );
      const groupSlug = sanitize(
        selectedGroupObj?.name || selectedGroupObj?.groupName || selectedGroupId,
      );
      const safeName =
        reportType === 'personal'
          ? `Personal_Task_Report_${toDateString(startDate)}_to_${toDateString(endDate)}.pdf`
          : `Group_Task_Report_${groupSlug}_${toDateString(startDate)}_to_${toDateString(endDate)}.pdf`;
      const path = `${ReactNativeBlobUtil.fs.dirs.CacheDir}/${safeName}`;
      await ReactNativeBlobUtil.fs.writeFile(path, pdfString, 'utf8');
      setReportFilePath(path);
    } catch (err) {
      console.error('[ExportReports] Generate failed:', err?.stack || err);
      Alert.alert(
        'Report Error',
        err?.message || 'Could not generate task report.',
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleOpen = async () => {
    if (!reportFilePath) {
      Alert.alert('No Report', 'Please generate a report first.');
      return;
    }

    try {
      if (Platform.OS === 'android') {
        await ReactNativeBlobUtil.android.actionViewIntent(
          reportFilePath,
          'application/pdf',
        );
      } else {
        await Share.share({
          title: report?.title || 'Task Report',
          url: reportFilePath,
        });
      }
    } catch (err) {
      console.error('[ExportReports] Open failed:', err?.stack || err);
      Alert.alert(
        'Open Failed',
        err?.message || 'Unable to open the generated PDF.',
      );
    }
  };

  const handleShare = async () => {
    if (!reportFilePath) {
      Alert.alert('No Report', 'Please generate a report first.');
      return;
    }

    try {
      const fileUri = reportFilePath.startsWith('file://')
        ? reportFilePath
        : `file://${reportFilePath}`;

      await RNShare.open({
        title: report?.title || 'Task Report',
        url: fileUri,
        type: 'application/pdf',
        filename: reportFilePath.split('/').pop(),
        failOnCancel: false,
      });
    } catch (err) {
      // Ignore user cancellation; show an alert only for real errors.
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('user did not share') || msg.includes('cancel')) {
        return;
      }
      console.error('[ExportReports] Share failed:', err?.stack || err);
      Alert.alert(
        'Share Failed',
        err?.message || 'Unable to share the generated PDF.',
      );
    }
  };

  const handleSave = async () => {
    if (!reportFilePath || !reportPdfString) {
      Alert.alert('No Report', 'Please generate a report first.');
      return;
    }

    try {
      const fileName = reportFilePath.split('/').pop();
      if (Platform.OS === 'android' && ReactNativeBlobUtil.MediaCollection) {
        await ReactNativeBlobUtil.MediaCollection.copyToMediaStore(
          {
            name: fileName,
            parentFolder: '',
            mimeType: 'application/pdf',
          },
          'Download',
          reportFilePath,
        );
        Alert.alert('Saved', 'Report saved to Downloads', [
          {
            text: 'Open',
            onPress: () => handleOpen(),
          },
          { text: 'OK' },
        ]);
      } else {
        const destDir =
          Platform.OS === 'android'
            ? ReactNativeBlobUtil.fs.dirs.DownloadDir
            : ReactNativeBlobUtil.fs.dirs.DocumentDir;
        const destPath = `${destDir}/${fileName}`;
        await ReactNativeBlobUtil.fs.cp(reportFilePath, destPath);
        Alert.alert('Saved', 'Report saved to Downloads', [
          {
            text: 'Open',
            onPress: () => handleOpen(),
          },
          { text: 'OK' },
        ]);
      }
    } catch (err) {
      console.error('[ExportReports] Save failed:', err?.stack || err);
      Alert.alert('Save Failed', err?.message || 'Unable to save PDF report.');
    }
  };

  const primaryText = theme.text || (isDark ? '#F9FAFB' : '#111827');
  const subText = theme.subText || (isDark ? '#9CA3AF' : '#6B7280');
  const cardBg = theme.card || (isDark ? '#1F2937' : '#FFFFFF');
  const bg = theme.bg || (isDark ? '#111827' : '#F3F4F6');

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: bg }]}>
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={cardBg}
      />

      <View style={[styles.header, { backgroundColor: cardBg }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backBtn}
        >
          <Icon name="arrow-back" size={22} color={primaryText} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: primaryText }]}>
          Export Task Reports
        </Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Step 1: Task Type */}
        <View style={[styles.card, { backgroundColor: cardBg }]}>
          <Text style={[styles.label, { color: primaryText }]}>
            1. Select Task Type
          </Text>
          <View style={styles.row}>
            {['personal', 'group'].map(type => {
              const active = reportType === type;
              return (
                <TouchableOpacity
                  key={type}
                  style={[
                    styles.segmentBtn,
                    {
                      backgroundColor: active
                        ? '#2563EB'
                        : isDark
                        ? '#374151'
                        : '#E5E7EB',
                    },
                  ]}
                  onPress={() => {
                    setReportType(type);
                    setReport(null);
                  }}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      { color: active ? '#FFFFFF' : primaryText },
                    ]}
                  >
                    {type === 'personal' ? 'Personal Tasks' : 'Group Tasks'}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Step 2: Group selector */}
        {reportType === 'group' && (
          <View style={[styles.card, { backgroundColor: cardBg }]}>
            <Text style={[styles.label, { color: primaryText }]}>
              2. Select Group
            </Text>
            {loadingGroups ? (
              <ActivityIndicator color="#2563EB" />
            ) : groups.length === 0 ? (
              <Text style={{ color: subText }}>No groups available.</Text>
            ) : (
              <View style={styles.chipsWrap}>
                {groups.map(g => {
                  const id = g.id ?? g.groupId;
                  const active = selectedGroupId === id;
                  return (
                    <TouchableOpacity
                      key={id}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: active
                            ? '#2563EB'
                            : isDark
                            ? '#374151'
                            : '#E5E7EB',
                        },
                      ]}
                      onPress={() => setSelectedGroupId(id)}
                    >
                      <Text
                        style={{
                          color: active ? '#FFFFFF' : primaryText,
                          fontWeight: '600',
                        }}
                      >
                        {g.name || g.groupName || `Group #${id}`}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </View>
        )}

        {/* Step 3: Date Range */}
        <View style={[styles.card, { backgroundColor: cardBg }]}>
          <Text style={[styles.label, { color: primaryText }]}>
            {reportType === 'group' ? '3.' : '2.'} Select Date Range
          </Text>
          <View style={styles.row}>
            <TouchableOpacity
              style={[
                styles.dateBtn,
                { backgroundColor: isDark ? '#374151' : '#F3F4F6' },
              ]}
              onPress={() => setShowStartPicker(true)}
            >
              <Text style={[styles.dateSub, { color: subText }]}>
                Start Date
              </Text>
              <Text style={[styles.dateVal, { color: primaryText }]}>
                {toDateString(startDate)}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.dateBtn,
                { backgroundColor: isDark ? '#374151' : '#F3F4F6' },
              ]}
              onPress={() => setShowEndPicker(true)}
            >
              <Text style={[styles.dateSub, { color: subText }]}>End Date</Text>
              <Text style={[styles.dateVal, { color: primaryText }]}>
                {toDateString(endDate)}
              </Text>
            </TouchableOpacity>
          </View>

          {showStartPicker && (
            <DateTimePicker
              value={startDate}
              mode="date"
              display="default"
              onChange={(event, date) => {
                setShowStartPicker(false);
                if (date) setStartDate(date);
              }}
            />
          )}
          {showEndPicker && (
            <DateTimePicker
              value={endDate}
              mode="date"
              display="default"
              onChange={(event, date) => {
                setShowEndPicker(false);
                if (date) setEndDate(date);
              }}
            />
          )}
        </View>

        {/* Step 4: Status Filter */}
        <View style={[styles.card, { backgroundColor: cardBg }]}>
          <Text style={[styles.label, { color: primaryText }]}>
            {reportType === 'group' ? '4.' : '3.'} Status Filter
          </Text>
          <View style={styles.chipsWrap}>
            {STATUS_OPTIONS.map(s => {
              const active = statusFilter === s;
              return (
                <TouchableOpacity
                  key={s}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active
                        ? '#2563EB'
                        : isDark
                        ? '#374151'
                        : '#E5E7EB',
                    },
                  ]}
                  onPress={() => setStatusFilter(s)}
                >
                  <Text
                    style={{
                      color: active ? '#FFFFFF' : primaryText,
                      fontWeight: '600',
                    }}
                  >
                    {s}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Generate Button */}
        <TouchableOpacity
          style={[styles.primaryBtn, generating && { opacity: 0.7 }]}
          disabled={generating}
          onPress={handleGenerate}
        >
          {generating ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <>
              <Icon name="document-text-outline" size={20} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>Generate Report</Text>
            </>
          )}
        </TouchableOpacity>

        {/* Generated Report Actions */}
        {report && (
          <View style={[styles.card, { backgroundColor: cardBg }]}>
            <Text style={[styles.label, { color: primaryText }]}>
              {report.title}
            </Text>
            <Text style={{ color: subText, marginBottom: 12 }}>
              {report.summary?.total ?? report.tasks?.length ?? 0} task(s) found
              {report.groupName ? ` • ${report.groupName}` : ''}
            </Text>

            <View style={styles.actionRow}>
              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: '#2563EB' }]}
                onPress={() => setPreviewVisible(true)}
              >
                <Icon name="eye-outline" size={18} color="#FFFFFF" />
                <Text style={styles.actionText}>Preview</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: '#059669' }]}
                onPress={handleShare}
              >
                <Icon name="share-social-outline" size={18} color="#FFFFFF" />
                <Text style={styles.actionText}>Share</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: '#4B5563' }]}
                onPress={handleSave}
              >
                <Icon name="download-outline" size={18} color="#FFFFFF" />
                <Text style={styles.actionText}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </ScrollView>

      {/* Preview Modal */}
      <Modal
        visible={previewVisible}
        animationType="slide"
        onRequestClose={() => setPreviewVisible(false)}
      >
        <SafeAreaView style={[styles.container, { backgroundColor: cardBg }]}>
          <View style={[styles.header, { backgroundColor: cardBg }]}>
            <TouchableOpacity
              onPress={() => setPreviewVisible(false)}
              style={styles.backBtn}
            >
              <Icon name="close" size={24} color={primaryText} />
            </TouchableOpacity>
            <Text style={[styles.headerTitle, { color: primaryText }]}>
              Report Preview
            </Text>
            <TouchableOpacity onPress={handleShare} style={styles.backBtn}>
              <Icon name="share-social-outline" size={22} color="#2563EB" />
            </TouchableOpacity>
          </View>
          <WebView
            originWhitelist={['*']}
            source={{ html: reportHtml }}
            style={{ flex: 1 }}
          />
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(0,0,0,0.1)',
  },
  backBtn: { width: 36, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 17, fontWeight: '700' },
  content: { padding: 14, gap: 12, paddingBottom: 32 },
  card: {
    borderRadius: 12,
    padding: 14,
    elevation: 1,
  },
  label: { fontSize: 14, fontWeight: '700', marginBottom: 10 },
  row: { flexDirection: 'row', gap: 10 },
  segmentBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  segmentText: { fontSize: 13, fontWeight: '700' },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18 },
  dateBtn: { flex: 1, borderRadius: 8, padding: 10 },
  dateSub: { fontSize: 11, marginBottom: 2 },
  dateVal: { fontSize: 14, fontWeight: '700' },
  primaryBtn: {
    backgroundColor: '#2563EB',
    borderRadius: 10,
    paddingVertical: 14,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  actionRow: { flexDirection: 'row', gap: 8 },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 8,
  },
  actionText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
});

export default ExportReportsScreen;
