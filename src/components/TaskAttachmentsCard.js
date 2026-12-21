import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Icon from '@react-native-vector-icons/ionicons';

import { useTheme } from '../context/ThemeContext';
import {
  attachmentAuthHeaders,
  attachmentViewUrl,
  deleteAttachment,
  downloadAttachmentToCache,
  formatFileSize,
  listAttachments,
  openLocalFile,
  pickAttachmentFile,
  uploadAttachment,
} from '../services/taskAttachmentsApi';

// ============================================================
// TASK ATTACHMENTS CARD
// ------------------------------------------------------------
// One self-contained "Attachments" section used by BOTH the
// personal task screen (TaskOverviewScreen) and the group task
// screen (TaskGroupOverviewScreen).
//
// It owns nothing outside itself: the list, upload, preview,
// download and delete state all live here, so the two task
// screens only add a single line:
//
//   <TaskAttachmentsCard taskId={task?.id} />
//
// Permissions are decided by the API:
//   * the list is only fetched for tasks the user may see
//     (a 403 is shown as "no access", not as a crash)
//   * `canDelete` on each row decides whether Delete appears;
//     the server still re-checks it on DELETE
//   * `taskId` is the only input — no user id, no group id,
//     nothing that could be tampered with to widen access
//
// Styling follows the group task screen's palette (blue accent,
// light/dark aware) so it looks native on both detail screens.
// ============================================================

const TaskAttachmentsCard = ({ taskId }) => {
  const { isDark } = useTheme();

  const colors = useMemo(
    () => ({
      card: isDark ? '#162032' : '#FFFFFF',
      cardSoft: isDark ? '#1C2A42' : '#F3F7FD',
      text: isDark ? '#F1F5F9' : '#0F172A',
      muted: isDark ? '#94A3B8' : '#64748B',
      border: isDark ? '#263650' : '#E2E8F0',
      primary: '#2563EB',
      primarySoft: isDark ? 'rgba(59,130,246,0.16)' : 'rgba(37,99,235,0.10)',
      success: '#10B981',
      successSoft: isDark ? 'rgba(16,185,129,0.16)' : 'rgba(16,185,129,0.12)',
      danger: '#DC2626',
      dangerSoft: isDark ? 'rgba(220,38,38,0.16)' : 'rgba(220,38,38,0.10)',
      warning: '#B45309',
      warningSoft: isDark ? 'rgba(245,158,11,0.16)' : 'rgba(245,158,11,0.12)',
      overlay: 'rgba(2,6,23,0.92)',
    }),
    [isDark],
  );

  const [attachments, setAttachments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);

  const [uploadingName, setUploadingName] = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);

  const [busyId, setBusyId] = useState(null); // download / delete in flight
  const [preview, setPreview] = useState(null); // image being previewed

  // JWT for the <Image> previews: <Image> cannot go through apiClient, so
  // the same token is passed as a header on the source.
  const [authHeaders, setAuthHeaders] = useState({});

  useEffect(() => {
    attachmentAuthHeaders()
      .then(setAuthHeaders)
      .catch(() => {});
  }, []);

  const handleSessionExpired = useCallback(() => {
    Alert.alert('Session Expired', 'Your session has expired. Please login again.');
  }, []);

  // ---------------- load ----------------
  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (!taskId) {
        setLoading(false);
        return;
      }

      if (!silent) {
        setLoading(true);
      }

      try {
        const result = await listAttachments(taskId);
        setAttachments(result.data);
        setError('');
        setForbidden(false);
      } catch (loadError) {
        const message = String(loadError?.message || '');

        if (/session expired/i.test(message)) {
          handleSessionExpired();
        }

        // 403 from the API: the task exists but is not ours. That is a
        // permission state, not an error worth shouting about.
        if (/permission/i.test(message) || /forbidden/i.test(message)) {
          setForbidden(true);
          setAttachments([]);
        } else if (!silent) {
          setError(message || 'Could not load attachments.');
        }
      } finally {
        setLoading(false);
      }
    },
    [taskId, handleSessionExpired],
  );

  useEffect(() => {
    load();
  }, [load]);

  // The task may have changed while another screen was open (another member
  // uploaded a file). Refreshing on focus keeps the list honest.
  useFocusEffect(
    useCallback(() => {
      load({ silent: true });
    }, [load]),
  );

  // ---------------- upload ----------------
  const handleAdd = useCallback(async () => {
    if (uploadingName) {
      return;
    }

    let file;

    try {
      file = await pickAttachmentFile();
    } catch (pickError) {
      // Frontend validation: unsupported type / over 10 MB / unreadable.
      // Nothing was uploaded.
      Alert.alert('Cannot attach file', pickError?.message || 'Please select a valid file.');
      return;
    }

    if (!file) {
      return; // user cancelled the picker
    }

    setUploadingName(file.name);
    setUploadProgress(0);

    try {
      const created = await uploadAttachment(taskId, file, setUploadProgress);

      // Append immediately so the new row shows without waiting for a refetch,
      // then refresh quietly to get the server's canonical ordering.
      setAttachments(previous => [...previous, created]);
      setError('');
      load({ silent: true });
    } catch (uploadError) {
      if (uploadError?.isSessionExpired) {
        handleSessionExpired();
      } else {
        Alert.alert('Upload failed', uploadError?.message || 'File upload failed. Please try again.');
      }
      load({ silent: true });
    } finally {
      setUploadingName('');
      setUploadProgress(0);
    }
  }, [taskId, uploadingName, load, handleSessionExpired]);

  // ---------------- view / download ----------------
  // One code path for every viewer. The server enforces who may read the
  // bytes (/download and /view both answer 403 for anyone who is neither the
  // task owner nor a live group member), so the app never has to decide.
  // Every row gets a Download button — only the delete button is limited to
  // the original uploader via `canDelete`.
  const handleOpen = useCallback(
    async attachment => {
      if (busyId) {
        return;
      }

      setBusyId(attachment.id);

      try {
        const saved = await downloadAttachmentToCache(attachment);
        const path = typeof saved === 'string' ? saved : saved?.path;

        await openLocalFile(path, attachment.contentType);
      } catch (openError) {
        if (openError?.isSessionExpired) {
          handleSessionExpired();
        } else {
          Alert.alert('Cannot open file', openError?.message || 'Could not download the file.');
        }
      } finally {
        setBusyId(null);
      }
    },
    [busyId, handleSessionExpired],
  );

  // ---------------- delete ----------------
  const handleDelete = useCallback(
    attachment => {
      if (!attachment?.canDelete || busyId) {
        return;
      }

      Alert.alert(
        'Remove attachment',
        `Remove "${attachment.originalFileName}" from this task? This cannot be undone.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Remove',
            style: 'destructive',
            onPress: async () => {
              setBusyId(attachment.id);

              try {
                await deleteAttachment(attachment.id);
                setAttachments(previous => previous.filter(item => item.id !== attachment.id));
              } catch (deleteError) {
                if (deleteError?.isSessionExpired) {
                  handleSessionExpired();
                } else {
                  Alert.alert(
                    'Delete failed',
                    deleteError?.message || 'Could not delete the attachment.',
                  );
                }
                load({ silent: true });
              } finally {
                setBusyId(null);
              }
            },
          },
        ],
      );
    },
    [busyId, load, handleSessionExpired],
  );

  // ---------------- row helpers ----------------
  const iconFor = attachment => {
    if (attachment?.isPdf) {
      return { name: 'document-text', color: '#DC2626', label: 'PDF' };
    }
    if (attachment?.fileExtension === 'png') {
      return { name: 'image', color: '#7C3AED', label: 'PNG' };
    }
    if (attachment?.fileExtension === 'webp') {
      return { name: 'image', color: '#0891B2', label: 'WEBP' };
    }
    return { name: 'image', color: '#2563EB', label: 'JPG' };
  };

  const thumbnailSource = attachment => ({
    uri: attachmentViewUrl(attachment),
    headers: authHeaders,
  });

  // ---------------- render ----------------
  if (forbidden) {
    return null; // the screen's own permission gate already decided this
  }

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
      {/* header */}
      <View style={styles.header}>
        <View style={[styles.headerIcon, { backgroundColor: colors.primarySoft }]}>
          <Icon name="attach" size={15} color={colors.primary} />
        </View>
        <Text style={[styles.headerTitle, { color: colors.text }]}>
          {attachments.length ? `Attachments (${attachments.length})` : 'Attachments'}
        </Text>
      </View>

      {/* upload button */}
      <TouchableOpacity
        testID="attachments-add"
        style={[
          styles.addBtn,
          {
            borderColor: colors.primary,
            backgroundColor: uploadingName ? colors.cardSoft : colors.primarySoft,
          },
        ]}
        onPress={handleAdd}
        disabled={Boolean(uploadingName)}
        activeOpacity={0.8}
      >
        {uploadingName ? (
          <>
            <ActivityIndicator size="small" color={colors.primary} />
            <View style={styles.addTextGroup}>
              <Text style={[styles.addText, { color: colors.primary }]} numberOfLines={1}>
                Uploading {uploadingName}
              </Text>
              <View style={[styles.progressTrack, { backgroundColor: colors.border }]}>
                <View
                  style={[
                    styles.progressFill,
                    { backgroundColor: colors.primary, width: `${Math.round(uploadProgress * 100)}%` },
                  ]}
                />
              </View>
            </View>
          </>
        ) : (
          <>
            <Icon name="cloud-upload-outline" size={17} color={colors.primary} />
            <Text style={[styles.addText, { color: colors.primary }]}>ADD ATTACHMENT</Text>
          </>
        )}
      </TouchableOpacity>

      <Text style={[styles.hint, { color: colors.muted }]}>
        Images (JPG, PNG, WebP) or PDF · up to 10 MB each
      </Text>

      {/* loading / empty / error */}
      {loading ? (
        <View style={styles.stateRow}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={[styles.stateText, { color: colors.muted }]}>Loading attachments…</Text>
        </View>
      ) : null}

      {!loading && error ? (
        <TouchableOpacity
          style={[styles.errorRow, { backgroundColor: colors.dangerSoft }]}
          onPress={() => load()}
          activeOpacity={0.8}
        >
          <Icon name="alert-circle-outline" size={15} color={colors.danger} />
          <Text style={[styles.errorText, { color: colors.danger }]} numberOfLines={2}>
            {error} Tap to retry.
          </Text>
        </TouchableOpacity>
      ) : null}

      {!loading && !error && attachments.length === 0 ? (
        <View style={[styles.emptyRow, { backgroundColor: colors.cardSoft }]}>
          <Icon name="document-attach-outline" size={18} color={colors.muted} />
          <Text style={[styles.stateText, { color: colors.muted }]}>
            No attachments yet. Add a PDF or an image.
          </Text>
        </View>
      ) : null}

      {/* rows */}
      {attachments.map(attachment => {
        const icon = iconFor(attachment);
        const isBusy = busyId === attachment.id;
        const canPreviewImage =
          Boolean(attachment.isImage) && attachment.fileAvailable !== false;

        return (
          <View
            key={String(attachment.id)}
            style={[styles.row, { backgroundColor: colors.cardSoft, borderColor: colors.border }]}
          >
            {/* icon or thumbnail */}
            {canPreviewImage ? (
              <TouchableOpacity
                style={styles.thumbWrap}
                onPress={() => setPreview(attachment)}
                activeOpacity={0.8}
              >
                <Image
                  source={thumbnailSource(attachment)}
                  style={[styles.thumb, { backgroundColor: colors.border }]}
                  resizeMode="cover"
                />
              </TouchableOpacity>
            ) : (
              <View style={[styles.fileIcon, { backgroundColor: `${icon.color}1A` }]}>
                <Icon name={icon.name} size={20} color={icon.color} />
              </View>
            )}

            {/* name + meta */}
            <View style={styles.textGroup}>
              <Text style={[styles.fileName, { color: colors.text }]} numberOfLines={1}>
                {attachment.originalFileName}
              </Text>
              <Text style={[styles.fileMeta, { color: colors.muted }]} numberOfLines={1}>
                {icon.label} · {formatFileSize(attachment.fileSize)}
              </Text>
              <Text style={[styles.fileMeta, { color: colors.muted }]} numberOfLines={1}>
                {attachment.uploaderName || 'Unknown user'}
                {attachment.fileAvailable === false ? '  ·  file unavailable' : ''}
              </Text>
            </View>

            {/* actions */}
            <View style={styles.actions}>
              {/* Everyone who may see this row may also open/download it.
                  Images get a preview (eye) button first; PDFs open straight
                  into the device viewer. The download button below is always
                  present, so a group member sees the same controls as the
                  creator — only Delete is limited to the uploader. */}
              {canPreviewImage ? (
                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: colors.primarySoft }]}
                  onPress={() => setPreview(attachment)}
                  disabled={isBusy}
                  activeOpacity={0.8}
                  accessibilityLabel="Preview image"
                >
                  <Icon name="eye-outline" size={17} color={colors.primary} />
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: colors.primarySoft }]}
                onPress={() => handleOpen(attachment)}
                disabled={isBusy}
                activeOpacity={0.8}
                accessibilityLabel="Download attachment"
              >
                {isBusy ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Icon name="download-outline" size={17} color={colors.primary} />
                )}
              </TouchableOpacity>

              {attachment.canDelete ? (
                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: colors.dangerSoft }]}
                  onPress={() => handleDelete(attachment)}
                  disabled={isBusy}
                  activeOpacity={0.8}
                  accessibilityLabel="Delete attachment"
                >
                  <Icon name="trash-outline" size={17} color={colors.danger} />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        );
      })}

      {/* image preview modal */}
      <Modal
        visible={Boolean(preview)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreview(null)}
      >
        <View style={[styles.previewBackdrop, { backgroundColor: colors.overlay }]}>
          <View style={styles.previewTopBar}>
            <Text style={styles.previewTitle} numberOfLines={1}>
              {preview?.originalFileName || ''}
            </Text>
            <View style={styles.previewTopActions}>
              <TouchableOpacity
                style={styles.previewBtn}
                onPress={() => {
                  const item = preview;
                  setPreview(null);
                  if (item) {
                    handleOpen(item);
                  }
                }}
                activeOpacity={0.8}
              >
                <Icon name="open-outline" size={19} color="#FFFFFF" />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.previewBtn}
                onPress={() => setPreview(null)}
                activeOpacity={0.8}
              >
                <Icon name="close" size={22} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          </View>

          {preview ? (
            <Image
              source={thumbnailSource(preview)}
              style={styles.previewImage}
              resizeMode="contain"
            />
          ) : null}

          <Text style={styles.previewMeta}>
            {preview
              ? `${formatFileSize(preview?.fileSize)} · ${preview?.uploaderName || 'Unknown user'}`
              : ''}
          </Text>
        </View>
      </Modal>
    </View>
  );
};

export default TaskAttachmentsCard;

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    marginTop: 14,
    elevation: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
  },
  headerIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 0.2,
  },

  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  addText: {
    fontSize: 12.5,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  addTextGroup: {
    flex: 1,
    gap: 5,
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: 4,
    borderRadius: 2,
  },

  hint: {
    fontSize: 11.5,
    marginTop: 8,
    marginBottom: 4,
  },

  stateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
  },
  stateText: {
    fontSize: 12.5,
    flex: 1,
  },
  emptyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    marginTop: 8,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginTop: 8,
  },
  errorText: {
    fontSize: 12.5,
    flex: 1,
    fontWeight: '600',
  },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 10,
    marginTop: 10,
  },
  thumbWrap: {
    width: 46,
    height: 46,
    borderRadius: 10,
    overflow: 'hidden',
  },
  thumb: {
    width: 46,
    height: 46,
  },
  fileIcon: {
    width: 46,
    height: 46,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  textGroup: {
    flex: 1,
    gap: 2,
  },
  fileName: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  fileMeta: {
    fontSize: 11.5,
  },
  actions: {
    flexDirection: 'row',
    gap: 6,
  },
  actionBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },

  previewBackdrop: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  previewTopBar: {
    position: 'absolute',
    top: 52,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  previewTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
  },
  previewTopActions: {
    flexDirection: 'row',
    gap: 8,
  },
  previewBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.16)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  previewImage: {
    width: '100%',
    height: '72%',
  },
  previewMeta: {
    position: 'absolute',
    bottom: 44,
    left: 0,
    right: 0,
    textAlign: 'center',
    color: '#CBD5E1',
    fontSize: 12,
  },
});
