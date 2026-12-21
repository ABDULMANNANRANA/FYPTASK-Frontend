import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Icon from '@react-native-vector-icons/ionicons';

import { useTheme } from '../context/ThemeContext';
import { apiClient } from '../utils/apiClient';

// ============================================================
// TASK COMMENTS CARD
// ------------------------------------------------------------
// One self-contained "Comments / Discussion" section used by BOTH
// the personal task screen (TaskOverviewScreen) and the group
// task screen (TaskGroupOverviewScreen), backed by the single
// TaskComments table on the server:
//
//   POST   /Task/{taskId}/comments          add a comment
//   GET    /Task/{taskId}/comments          list, oldest first
//   PUT    /Task/comments/{commentId}       edit your own comment
//   DELETE /Task/comments/{commentId}       delete your own comment
//
// It owns nothing outside itself: the list, composer, edit and
// delete state all live here, so the two task screens only add
// a single line:
//
//   <TaskCommentsCard taskId={task?.id} />
//
// Permissions are decided by the API on every call:
//   * personal tasks: only the task's creator may use this card
//     (a 403 on load hides the card, exactly like attachments)
//   * group tasks: live group members only; someone removed from
//     the group loses access immediately, even to old comments
//   * `isOwnComment` on each row decides whether Edit/Delete
//     appear; the server re-checks authorship on PUT/DELETE
//   * `taskId` is the only input — no user id, no group id,
//     nothing that could be tampered with to widen access
//
// Styling follows the attachments card's palette (blue accent,
// light/dark aware) so it looks native on both detail screens.
// ============================================================

// Must match the server's limit (TaskController.CommentMaxLength).
const MAX_COMMENT_LENGTH = 2000;

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

const formatTimeOfDay = date => {
  const hours = date.getHours();
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${String(date.getMinutes()).padStart(2, '0')} ${suffix}`;
};

// "Today, 10:30 AM" / "Yesterday, 9:05 PM" / "12 Oct 2026, 11:15 AM".
// The server stores server-local time without a zone suffix, which
// JS parses as device-local time — the same convention the
// notification inbox already uses for sentAt.
const formatCommentTime = value => {
  if (!value) {
    return '';
  }

  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) {
    return String(value);
  }

  const time = formatTimeOfDay(date);
  const today = new Date();

  if (date.toDateString() === today.toDateString()) {
    return `Today, ${time}`;
  }

  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);

  if (date.toDateString() === yesterday.toDateString()) {
    return `Yesterday, ${time}`;
  }

  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}, ${time}`;
};

const initialsOf = name => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) {
    return '?';
  }
  return (parts[0][0] + (parts[1]?.[0] || '')).toUpperCase();
};

const TaskCommentsCard = ({ taskId }) => {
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
      danger: '#DC2626',
      dangerSoft: isDark ? 'rgba(220,38,38,0.16)' : 'rgba(220,38,38,0.10)',
    }),
    [isDark],
  );

  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [busyId, setBusyId] = useState(null); // delete in flight

  const handleSessionExpired = useCallback(() => {
    Alert.alert('Session Expired', 'Your session has expired. Please login again.');
  }, []);

  const isSessionExpired = errorValue =>
    /session expired/i.test(String(errorValue?.message || ''));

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
        const result = await apiClient(`/Task/${taskId}/comments`);
        setComments(Array.isArray(result?.data) ? result.data : []);
        setError('');
        setForbidden(false);
      } catch (loadError) {
        const message = String(loadError?.message || '');

        if (isSessionExpired(loadError)) {
          handleSessionExpired();
        }

        // 403 from the API: this task's comments are not ours to see
        // (someone else's personal task, or we left the group). That
        // is a permission state, not an error worth shouting about —
        // the card simply does not render, like attachments.
        if (/permission/i.test(message) || /forbidden/i.test(message)) {
          setForbidden(true);
          setComments([]);
        } else if (!silent) {
          setError(message || 'Could not load comments.');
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

  // The discussion may have moved on while another screen was open
  // (another member commented). Refreshing on focus keeps it honest
  // without a spinner over the existing list.
  useFocusEffect(
    useCallback(() => {
      load({ silent: true });
    }, [load]),
  );

  // ---------------- add comment ----------------
  const handleSend = useCallback(async () => {
    if (sending || !taskId) {
      return;
    }

    const text = draft.trim();

    if (!text) {
      Alert.alert('Write a comment', 'Please type something before posting.');
      return;
    }

    if (text.length > MAX_COMMENT_LENGTH) {
      Alert.alert(
        'Comment too long',
        `Please keep comments under ${MAX_COMMENT_LENGTH} characters.`,
      );
      return;
    }

    setSending(true);

    try {
      const result = await apiClient(`/Task/${taskId}/comments`, {
        method: 'POST',
        body: JSON.stringify({ commentText: text }),
      });

      // Append immediately so the new comment shows without waiting
      // for a refetch, then refresh quietly for the server's
      // canonical copy (timestamps, ordering).
      if (result?.data) {
        setComments(previous => [...previous, result.data]);
      }
      setDraft(''); // cleared only on success; kept on failure below
      setError('');
      Keyboard.dismiss();
      load({ silent: true });
    } catch (sendError) {
      // The draft is deliberately left untouched so nothing typed is lost.
      if (isSessionExpired(sendError)) {
        handleSessionExpired();
      } else {
        Alert.alert(
          'Could not post comment',
          sendError?.message || 'Failed to add comment. Please try again.',
        );
      }
    } finally {
      setSending(false);
    }
  }, [sending, taskId, draft, load, handleSessionExpired]);

  // ---------------- edit comment ----------------
  const startEdit = useCallback(comment => {
    if (!comment?.isOwnComment || busyId || savingEdit) {
      return;
    }
    setEditingId(comment.id);
    setEditText(comment.commentText || '');
  }, [busyId, savingEdit]);

  const cancelEdit = useCallback(() => {
    setEditingId(null);
    setEditText('');
  }, []);

  const handleSaveEdit = useCallback(
    async comment => {
      if (savingEdit) {
        return;
      }

      const text = editText.trim();

      if (!text) {
        Alert.alert('Comment cannot be empty', 'Please type something before saving.');
        return;
      }

      if (text.length > MAX_COMMENT_LENGTH) {
        Alert.alert(
          'Comment too long',
          `Please keep comments under ${MAX_COMMENT_LENGTH} characters.`,
        );
        return;
      }

      setSavingEdit(true);

      try {
        const result = await apiClient(`/Task/comments/${comment.id}`, {
          method: 'PUT',
          body: JSON.stringify({ commentText: text }),
        });

        setComments(previous =>
          previous.map(item =>
            item.id === comment.id
              ? { ...item, ...(result?.data || {}), commentText: text }
              : item,
          ),
        );
        setEditingId(null);
        setEditText('');
        load({ silent: true });
      } catch (saveError) {
        if (isSessionExpired(saveError)) {
          handleSessionExpired();
        } else {
          Alert.alert(
            'Could not update comment',
            saveError?.message || 'Failed to update comment. Please try again.',
          );
          load({ silent: true });
        }
      } finally {
        setSavingEdit(false);
      }
    },
    [savingEdit, editText, load, handleSessionExpired],
  );

  // ---------------- delete comment ----------------
  const handleDelete = useCallback(
    comment => {
      if (!comment?.isOwnComment || busyId) {
        return;
      }

      Alert.alert(
        'Delete comment',
        'Delete this comment? This cannot be undone.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: async () => {
              setBusyId(comment.id);

              try {
                await apiClient(`/Task/comments/${comment.id}`, {
                  method: 'DELETE',
                });
                setComments(previous =>
                  previous.filter(item => item.id !== comment.id),
                );
                if (editingId === comment.id) {
                  cancelEdit();
                }
              } catch (deleteError) {
                if (isSessionExpired(deleteError)) {
                  handleSessionExpired();
                } else {
                  Alert.alert(
                    'Could not delete comment',
                    deleteError?.message || 'Failed to delete comment. Please try again.',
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
    [busyId, editingId, cancelEdit, load, handleSessionExpired],
  );

  // ---------------- render ----------------
  if (forbidden) {
    return null; // the API's permission gate already decided this
  }

  const draftLength = draft.trim().length;

  return (
    <View
      style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}
    >
      {/* header */}
      <View style={styles.header}>
        <View style={[styles.headerIcon, { backgroundColor: colors.primarySoft }]}>
          <Icon name="chatbubbles-outline" size={15} color={colors.primary} />
        </View>
        <Text style={[styles.headerTitle, { color: colors.text }]}>
          {comments.length ? `Comments / Discussion (${comments.length})` : 'Comments / Discussion'}
        </Text>
      </View>

      {/* loading / error / empty */}
      {loading ? (
        <View style={styles.stateRow}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={[styles.stateText, { color: colors.muted }]}>Loading comments…</Text>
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

      {!loading && !error && comments.length === 0 ? (
        <View style={[styles.emptyRow, { backgroundColor: colors.cardSoft }]}>
          <Icon name="chatbubbles-outline" size={18} color={colors.muted} />
          <Text style={[styles.stateText, { color: colors.muted }]}>
            No comments yet. Start the discussion below.
          </Text>
        </View>
      ) : null}

      {/* comment rows, oldest first (the server orders them) */}
      {comments.map(comment => {
        const isEditing = editingId === comment.id && comment.isOwnComment;
        const isDeleting = busyId === comment.id;

        return (
          <View
            key={String(comment.id)}
            style={[styles.row, { backgroundColor: colors.cardSoft, borderColor: colors.border }]}
          >
            <View style={[styles.avatar, { backgroundColor: colors.primarySoft }]}>
              <Text style={[styles.avatarText, { color: colors.primary }]}>
                {initialsOf(comment.authorName)}
              </Text>
            </View>

            <View style={styles.rowText}>
              <Text style={[styles.authorName, { color: colors.text }]} numberOfLines={1}>
                {comment.authorName || 'Unknown user'}
              </Text>

              {isEditing ? (
                <View style={styles.editBox}>
                  <TextInput
                    style={[
                      styles.editInput,
                      {
                        color: colors.text,
                        borderColor: colors.border,
                        backgroundColor: colors.card,
                      },
                    ]}
                    value={editText}
                    onChangeText={setEditText}
                    placeholder="Write a comment…"
                    placeholderTextColor={colors.muted}
                    multiline
                    autoFocus
                    editable={!savingEdit}
                    maxLength={MAX_COMMENT_LENGTH}
                  />
                  <View style={styles.editActions}>
                    <TouchableOpacity
                      style={[styles.cancelBtn, { borderColor: colors.border }]}
                      onPress={cancelEdit}
                      disabled={savingEdit}
                      activeOpacity={0.8}
                    >
                      <Text style={[styles.cancelText, { color: colors.muted }]}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.saveBtn, { backgroundColor: colors.primary }]}
                      onPress={() => handleSaveEdit(comment)}
                      disabled={savingEdit}
                      activeOpacity={0.8}
                      accessibilityLabel="Save comment"
                    >
                      {savingEdit ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <>
                          <Icon name="checkmark" size={14} color="#FFFFFF" />
                          <Text style={styles.saveText}>Save</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              ) : (
                <>
                  <Text style={[styles.commentText, { color: colors.text }]}>
                    {comment.commentText}
                  </Text>
                  <Text style={[styles.commentMeta, { color: colors.muted }]}>
                    {formatCommentTime(comment.createdAt)}
                    {comment.updatedAt ? ' · Edited' : ''}
                  </Text>
                </>
              )}
            </View>

            {comment.isOwnComment && !isEditing ? (
              <View style={styles.actions}>
                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: colors.primarySoft }]}
                  onPress={() => startEdit(comment)}
                  disabled={Boolean(busyId) || savingEdit}
                  activeOpacity={0.8}
                  accessibilityLabel="Edit comment"
                >
                  <Icon name="create-outline" size={15} color={colors.primary} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: colors.dangerSoft }]}
                  onPress={() => handleDelete(comment)}
                  disabled={Boolean(busyId)}
                  activeOpacity={0.8}
                  accessibilityLabel="Delete comment"
                >
                  {isDeleting ? (
                    <ActivityIndicator size="small" color={colors.danger} />
                  ) : (
                    <Icon name="trash-outline" size={15} color={colors.danger} />
                  )}
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        );
      })}

      {/* composer */}
      <View style={styles.composer}>
        <TextInput
          style={[
            styles.input,
            {
              color: colors.text,
              borderColor: colors.border,
              backgroundColor: colors.cardSoft,
            },
          ]}
          value={draft}
          onChangeText={setDraft}
          placeholder="Write a comment…"
          placeholderTextColor={colors.muted}
          multiline
          editable={!sending}
          maxLength={MAX_COMMENT_LENGTH}
        />
        <TouchableOpacity
          testID="comments-send"
          style={[
            styles.sendBtn,
            {
              backgroundColor: sending || !draftLength ? colors.border : colors.primary,
            },
          ]}
          onPress={handleSend}
          disabled={sending || !draftLength}
          activeOpacity={0.8}
          accessibilityLabel="Send comment"
        >
          {sending ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Icon name="send" size={17} color="#FFFFFF" />
          )}
        </TouchableOpacity>
      </View>

      {draftLength ? (
        <Text style={[styles.charCount, { color: colors.muted }]}>
          {draftLength}/{MAX_COMMENT_LENGTH}
        </Text>
      ) : null}
    </View>
  );
};

export default TaskCommentsCard;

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
    alignItems: 'flex-start',
    gap: 10,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    marginTop: 10,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  authorName: {
    fontSize: 13,
    fontWeight: '700',
  },
  commentText: {
    fontSize: 13.5,
    lineHeight: 19,
    marginTop: 2,
  },
  commentMeta: {
    fontSize: 11.5,
    marginTop: 4,
  },

  actions: {
    gap: 6,
  },
  actionBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },

  editBox: {
    marginTop: 6,
  },
  editInput: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
    fontSize: 13.5,
    minHeight: 44,
    maxHeight: 110,
    textAlignVertical: 'top',
  },
  editActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 8,
  },
  cancelBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  cancelText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    minWidth: 76,
  },
  saveText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
    marginTop: 14,
  },
  input: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    maxHeight: 110,
    textAlignVertical: 'top',
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  charCount: {
    fontSize: 11,
    marginTop: 6,
    textAlign: 'right',
  },
});
