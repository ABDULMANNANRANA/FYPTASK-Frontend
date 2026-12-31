import { pktNowWall, pktTodayString, toWallDate, wallDateTimeString, formatWallTime } from '../utils/appTime';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, StatusBar,
  StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import DateTimePicker from '@react-native-community/datetimepicker';
import Icon from '@react-native-vector-icons/ionicons';
import { useTheme } from '../context/ThemeContext';
import { useTaskRecipients } from '../hooks/useTaskRecipients';
import { apiClient } from '../utils/apiClient';
import { createTaskPayload, initialRecipientKey } from '../utils/taskRecipients';
import { DEFAULT_TASK_PRIORITY, TASK_PRIORITY_OPTIONS, taskPriorityMeta } from '../utils/taskPriority';
import { DEFAULT_TASK_VISIBILITY } from '../utils/taskVisibility';
import { dateOnlyString } from '../utils/taskDates';
import { refreshSelfTaskReminders } from '../utils/reminderScheduler';
import { defaultRecurrence, recurrenceIsValid } from '../utils/recurrence';
import { DEFAULT_GEOFENCE_RADIUS_METERS, taskCoordinates } from '../services/location';
import { takePickedLocation } from '../services/locationPicker';
import { takePickedVisibilityPeople, setVisibilityPickerDraft } from '../services/taskVisibilityPicker';
import { formatAssignmentDistance } from '../services/taskAssignment';
import { addTaskDependencies, getDependencyCandidates } from '../services/taskDependencies';
import LocationCard from './LocationCard';
import RecurrencePicker from './RecurrencePicker';
import TaskRecipientDropdown from './TaskRecipientDropdown';
import TaskVisibilitySelector from './TaskVisibilitySelector';
import TaskReliabilityCard, { TaskReliabilityBadge } from './TaskReliabilityCard';
import { useTaskReliability } from '../hooks/useTaskReliability';
import { useVipUserIds } from '../hooks/useVipUserIds';
import VipBadge from './VipBadge';

const MODES = [
  { key: 'time', label: 'Time Based', screen: 'AddTaskTimeBased', icon: 'time-outline' },
  { key: 'non', label: 'Non Time Based', screen: 'AddTaskNonTimeBased', icon: 'list-outline' },
  { key: 'location', label: 'Location Based', screen: 'AddTaskLocationBased', icon: 'location-outline' },
];
const initialDate = value => {
  const date = value ? toWallDate(value) ?? new Date(NaN) : pktNowWall();
  if (Number.isNaN(date.getTime())) return pktNowWall();
  date.setSeconds(0, 0);
  return date;
};
// Default due date/time for a NEW task: one hour from now. Defaulting to
// the current minute meant the task was already past due by the time the
// user finished typing, so it expired instantly and vanished from the
// dashboard. A draft (mode switch / edit) keeps its chosen values above.
const defaultDueDateTime = () => {
  const date = pktNowWall();
  date.setSeconds(0, 0);
  date.setHours(date.getHours() + 1);
  return date;
};

// All three public AddTask screen names use this form so recipient selection,
// request validation and recipient payloads cannot drift between task types.
const AddTaskForm = ({ navigation, route, mode }) => {
  const { theme, isDark } = useTheme();
  const draft = route?.params?.draft;
  const [title, setTitle] = useState(draft?.title || '');
  const [description, setDescription] = useState(draft?.description || '');
  // Task priority (Low | Medium | High) — stored on the task itself and shown
  // to everyone who can see it. Defaults to Medium, which is also the backend
  // default, so nothing changes for a task created without touching it.
  const [priority, setPriority] = useState(draft?.priority || DEFAULT_TASK_PRIORITY);
  // Custom Task Privacy & Visibility Management — Everyone / My Groups /
  // Selected People. Defaults to Selected with nobody picked, which is
  // the same private-by-default behaviour a task had before this
  // feature existed.
  const [visibility, setVisibility] = useState(draft?.visibility || DEFAULT_TASK_VISIBILITY);
  const [visibilityUserIds, setVisibilityUserIds] = useState(draft?.visibilityUserIds || []);
  const [date, setDate] = useState(() => (draft?.date ? initialDate(draft.date) : defaultDueDateTime()));
  const [locationSchedule, setLocationSchedule] = useState(draft?.locationSchedule || null);
  const [picker, setPicker] = useState(null);
  const [geofence, setGeofence] = useState(() => draft?.geofence || ({ latitude: null, longitude: null,
    geofenceRadiusMeters: DEFAULT_GEOFENCE_RADIUS_METERS, geofenceEnabled: true }));
  const [mentionedUserIds, setMentionedUserIds] = useState(draft?.mentionedUserIds || []);
  // Recurrence defaults to "does not repeat", so an existing task creation
  // flow produces exactly the same request it always did.
  const [recurrence, setRecurrence] = useState(() => draft?.recurrence || defaultRecurrence(initialDate(draft?.date)));
  const [isGroupArrival, setIsGroupArrival] = useState(draft?.isGroupArrival || false);
  const [requiredMemberIds, setRequiredMemberIds] = useState(draft?.requiredMemberIds || []);
  const [destinationName, setDestinationName] = useState(draft?.destinationName || '');
  const [destinationAddress, setDestinationAddress] = useState(draft?.destinationAddress || '');
  // Group arrival — building / floor / destination stages. All optional,
  // layered on top of `geofence` above (which stays the monitoring radius,
  // untouched). Leaving these unset behaves exactly like an arrival task
  // created before this feature existed — stages 2-4 are simply inert.
  const [buildingPoint, setBuildingPoint] = useState(() => draft?.buildingPoint ||
    ({ latitude: null, longitude: null, geofenceRadiusMeters: 50, geofenceEnabled: false }));
  const [finalDestinationPoint, setFinalDestinationPoint] = useState(() => draft?.finalDestinationPoint ||
    ({ latitude: null, longitude: null, geofenceRadiusMeters: 25, geofenceEnabled: false }));
  const [floorLabel, setFloorLabel] = useState(draft?.floorLabel || '');
  // Feature 8 — assignment method for group location tasks: 'manual'
  // keeps the existing pick-a-task behaviour, 'nearest' starts the
  // sequential nearest-member offer flow right after creation.
  const [assignmentMethod, setAssignmentMethod] = useState(draft?.assignmentMethod || 'manual');
  const [responseTimeout, setResponseTimeout] = useState(draft?.responseTimeout || '2');
  const [members, setMembers] = useState([]);
  const [membersGroupId, setMembersGroupId] = useState(null);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState('');
  const [membersRevision, setMembersRevision] = useState(0);
  // Task 4 — prerequisite task ids chosen in the picker below.
  // Restored from a navigation draft, and keyed by scope so
  // switching personal/group resets the selection.
  const [selectedDependencyIds, setSelectedDependencyIds] = useState(() =>
    (draft?.dependsOnTaskIds || []).map(Number),
  );
  const [dependencyCandidates, setDependencyCandidates] = useState([]);
  const [dependencyCandidatesLoading, setDependencyCandidatesLoading] = useState(false);
  const [dependencyCandidatesError, setDependencyCandidatesError] = useState('');
  const dependenciesScopeKey = `${mode}:${groupId || 0}`;
  const [dependenciesScope, setDependenciesScope] = useState(dependenciesScopeKey);
  if (dependenciesScope !== dependenciesScopeKey) {
    setDependenciesScope(dependenciesScopeKey);
    setSelectedDependencyIds([]);
    setDependencyCandidates([]);
    setDependencyCandidatesError('');
  }
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const busy = useRef(false);
  const recipients = useTaskRecipients(initialRecipientKey(route?.params));
  const selected = recipients.selected;
  const groupId = selected?.type === 'group' ? selected.groupId : null;
  // Rule-based Task Responsibility & Reliability Analysis — purely
  // informational; never affects canSubmit or the payload. Only looked
  // up when assigning directly to one contact (the one case where the
  // creator picks a single specific person to hand the task to).
  const contactReliability = useTaskReliability(selected?.type === 'contact' ? selected.userId : null);
  const reliabilityAlertedKey = useRef(null);
  useEffect(() => {
    const data = contactReliability.data;
    if (selected?.type !== 'contact' || !data) return;
    if (reliabilityAlertedKey.current === selected.key) return;
    if (data.reliabilityCategory !== 'Average' && data.reliabilityCategory !== 'Low') return;
    reliabilityAlertedKey.current = selected.key;
    Alert.alert('Reliability note', data.recommendation, [
      { text: 'Select Another Member', style: 'cancel' },
      { text: 'Continue Anyway', style: 'default' },
    ]);
  }, [contactReliability.data, selected?.type, selected?.key]);
  // VIP Persons — whenever the recipient (or any checked required member,
  // for a group-arrival task) matches one of this user's own VIP persons,
  // the task is always treated as High priority (mirrors the backend's
  // own enforced rule in ManagmentController.CreateTask — this is only a
  // visual preview so the chip reflects it immediately before submit).
  const { vipUserIds } = useVipUserIds();
  const selectedIsVip = selected?.type === 'contact' && vipUserIds.has(selected.userId);
  const requiredMemberIsVip = requiredMemberIds.some(id => vipUserIds.has(id));
  useEffect(() => {
    if (selectedIsVip || requiredMemberIsVip) {
      setPriority('High');
    }
  }, [selectedIsVip, requiredMemberIsVip]);
  const isTimeBased = mode === 'time' || (mode === 'location' && locationSchedule === 'time');
  const text = theme.text || '#0F172A';
  const muted = theme.subText || '#64748B';
  const primary = theme.primary || '#0284C7';
  const border = theme.border || '#D8E1EA';
  const surface = theme.card || '#FFFFFF';
  const input = theme.inputBg || (isDark ? '#0F172A' : '#F8FAFC');
  const locked = saving || submitted;

  useFocusEffect(useCallback(() => {
    if (mode !== 'location') return;
    const picked = takePickedLocation();
    if (!picked) return;
    // Routed by which LocationCard opened the picker — see
    // LocationCard's pickerTarget prop and locationPicker.js.
    if (picked.target === 'building') {
      setBuildingPoint(current => ({ ...current, ...picked }));
      return;
    }
    if (picked.target === 'finalDestination') {
      setFinalDestinationPoint(current => ({ ...current, ...picked }));
      return;
    }
    setGeofence(current => ({ ...current, ...picked }));
  }, [mode]));

  useFocusEffect(useCallback(() => {
    const picked = takePickedVisibilityPeople();
    if (picked) setVisibilityUserIds(picked);
  }, []));

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setMembers([]);
    setMembersError('');
    setMembersGroupId(null);
    if (!groupId) { setMembersLoading(false); return () => controller.abort(); }
    setMembersLoading(true);
    (async () => {
      try {
        const response = await apiClient(`/Managment/group/${groupId}/members`, { signal: controller.signal });
        if (!response?.success || !Array.isArray(response?.data?.members)) throw new Error('Group members could not be loaded.');
        const eligible = response.data.members.filter(member => member.isRegistered !== false &&
          Number.isSafeInteger(Number(member.userId)) && Number(member.userId) > 0 &&
          String(member.userId) !== String(recipients.currentUserId));
        if (!active) return;
        setMembers(eligible);
        setMentionedUserIds(current => current.filter(id => eligible.some(member => Number(member.userId) === Number(id))));
        setMembersGroupId(groupId);
      } catch (failure) { if (active) setMembersError(failure.message || 'Group members could not be loaded.'); }
      finally { if (active) setMembersLoading(false); }
    })();
    return () => { active = false; controller.abort(); };
  }, [groupId, recipients.currentUserId, membersRevision]);

  // Task 4 — eligible prerequisites: the caller's own personal
  // tasks, or this group's tasks (the API enforces the scope).
  useEffect(() => {
    if (mode === 'group' && !groupId) {
      setDependencyCandidates([]);
      return;
    }
    let cancelled = false;
    setDependencyCandidatesLoading(true);
    setDependencyCandidatesError('');
    getDependencyCandidates({ groupId: mode === 'group' ? groupId : null })
      .then(response => {
        if (cancelled) return;
        if (!response?.success || !Array.isArray(response?.data)) {
          throw new Error(response?.message || 'Could not load tasks for dependencies.');
        }
        setDependencyCandidates(response.data);
      })
      .catch(nextError => {
        if (!cancelled) setDependencyCandidatesError(nextError.message || 'Could not load tasks.');
      })
      .finally(() => {
        if (!cancelled) setDependencyCandidatesLoading(false);
      });
    return () => { cancelled = true; };
  }, [mode, groupId]);

  const toggleDependency = id => {
    const numericId = Number(id);
    setSelectedDependencyIds(current =>
      current.includes(numericId)
        ? current.filter(value => value !== numericId)
        : [...current, numericId],
    );
  };

  const chooseRecipient = key => {
    if (key === recipients.selectedKey) return;
    setIsGroupArrival(false);
    setRequiredMemberIds([]);
    setMentionedUserIds([]);
    setMembers([]);
    setMembersGroupId(null);
    recipients.setSelectedKey(key);
  };
  const changeMode = next => {
    if (locked || next.key === mode) return;
    if (next.key !== 'location') {
      setIsGroupArrival(false);
      setRequiredMemberIds([]);
    }
    navigation.replace(next.screen, { draft: { title, description, date: wallDateTimeString(date),
      priority, visibility, visibilityUserIds, recipientKey: recipients.selectedKey, geofence, mentionedUserIds,
      isGroupArrival: next.key === 'location' && isGroupArrival,
      requiredMemberIds: next.key === 'location' ? requiredMemberIds : [], destinationName, destinationAddress,
      buildingPoint: next.key === 'location' ? buildingPoint : null,
      finalDestinationPoint: next.key === 'location' ? finalDestinationPoint : null,
      floorLabel: next.key === 'location' ? floorLabel : '',
      recurrence, dependsOnTaskIds: selectedDependencyIds,
      assignmentMethod, responseTimeout,
      locationSchedule: mode === 'location' ? locationSchedule : mode } });
  };
  const changeDate = (event, value) => {
    if (Platform.OS === 'android' || event?.type === 'dismissed') setPicker(null);
    if (!value || event?.type === 'dismissed') return;
    setDate(previous => {
      const next = new Date(previous);
      if (picker === 'date') next.setFullYear(value.getFullYear(), value.getMonth(), value.getDate());
      else next.setHours(value.getHours(), value.getMinutes(), 0, 0);
      return next;
    });
  };
  const groupReady = !groupId || (!membersLoading && !membersError && membersGroupId === groupId);
  const placeReady = mode !== 'location' || (!!taskCoordinates(geofence) && !!locationSchedule);
  const supportedArrivalRadius = [100, 200, 500].includes(Number(geofence?.geofenceRadiusMeters));
  // A group-arrival task is a single physical event and cannot repeat, so the
  // recurrence block is hidden (and forced off) for it — recurrence validity
  // is simply not a factor for it, not an always-false blocker.
  const recurrenceEnabled = isGroupArrival || recurrenceIsValid(recurrence);
  const canSubmit = !locked && recipients.ready && groupReady && placeReady && !!title.trim() && !!description.trim() &&
    recurrenceEnabled &&
    (!isGroupArrival || (mode === 'location' && selected?.type === 'group' && supportedArrivalRadius && requiredMemberIds.length > 0));
  const submit = async () => {
    // A ref closes the rapid-double-tap window before React updates disabled state.
    if (busy.current || submitted) return;
    if (!canSubmit) { Alert.alert('Complete the form', 'Enter the task details, choose an available recipient and schedule, and finish the repeat options.'); return; }
    // A past due date/time would expire the task the moment it is created
    // (and hide it from the dashboard), so block it here with a clear fix.
    if (isTimeBased && date.getTime() <= Date.now()) {
      Alert.alert('Due time has passed', 'Please choose a future date and time for this time-based task.');
      return;
    }
    if (!isTimeBased && dateOnlyString(date) < pktTodayString()) {
      Alert.alert('Due date has passed', 'Please choose today or a future date for this task.');
      return;
    }
    busy.current = true;
    setSaving(true);
    try {
      const payload = createTaskPayload({ mode, locationSchedule, title, description, date,
        recipient: selected, geofence, mentionedUserIds, isGroupArrival,
        requiredMemberIds, destinationName: destinationName || title, destinationAddress,
        buildingPoint, finalDestinationPoint, floorLabel,
        assignmentMethod, responseTimeoutMinutes: responseTimeout,
        priority, visibility, visibilityUserIds,
        recurrence: isGroupArrival ? { type: 'none' } : recurrence });
      const result = await apiClient('/Managment/task', { method: 'POST', body: JSON.stringify(payload) });
      if (!result?.success || !result?.data?.id) throw new Error('The server did not confirm task creation.');
      setSubmitted(true);
      // Task 4 — link the chosen prerequisites to the new task.
      // The task itself already exists, so a linking failure is
      // reported separately (its dependencies can be added from
      // the task screen) instead of failing the creation.
      if (selectedDependencyIds.length > 0) {
        try {
          await addTaskDependencies(result.data.id, selectedDependencyIds);
        } catch (linkFailure) {
          Alert.alert('Task created, dependencies not linked',
            `Your task was created, but its prerequisites could not be linked: ${linkFailure.message || 'please add them from the task screen.'}`);
        }
      }
      refreshSelfTaskReminders();
      const repeatNote = payload.recurrenceType
        ? ' The next one will be created automatically when you complete this one.'
        : '';
      // Feature 8 — surface the sequential-offer outcome when the task
      // was created with "Assign to Nearest Member".
      const assignment = result?.data?.assignment;
      const nearestNote = assignment
        ? assignment.started
          ? ` Nearest-member assignment started: ${assignment.currentRecipient?.name || 'the nearest member'} was offered the task (${formatAssignmentDistance(assignment.currentRecipient?.distanceInMeters) || 'nearest'}) and has 2 minutes to respond.`
          : ` ${assignment.message || 'Nearest-member assignment did not start.'}`
        : '';
      const message = (isGroupArrival ? 'Arrival task created. Required members can open the Arrivals screen and share their location while travelling.'
        : selected.type === 'contact' ? `Task assigned to ${selected.name}. It will appear in their personal dashboard.`
        : selected.type === 'group' ? `Task added to ${selected.name}. Group members can pick it.`
          : 'Your personal task has been created.') + repeatNote + nearestNote;
      Alert.alert('Task created', message, [{ text: 'OK', onPress: () => {
        if (navigation.canGoBack()) navigation.goBack(); else navigation.navigate('HomeDashboard');
      } }]);
    } catch (failure) {
      if (failure.status === 403 || failure.status === 404) recipients.reload();
      Alert.alert('Could not create task', failure.message || 'Please try again.');
    } finally { busy.current = false; setSaving(false); }
  };
  const toggleMention = userId => setMentionedUserIds(current => current.includes(userId)
    ? current.filter(id => id !== userId) : [...current, userId]);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.bg || '#F1F5F9' }]}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={theme.bg || '#F1F5F9'} />
      <View style={[styles.header, { borderBottomColor: border }]}>
        <TouchableOpacity onPress={() => navigation.goBack()} disabled={saving} accessibilityLabel="Go back" style={styles.back}>
          <Icon name="arrow-back" size={24} color={text} />
        </TouchableOpacity>
        <View style={styles.headerCopy}><Text style={[styles.heading, { color: text }]}>New Task</Text>
          <Text style={[styles.subheading, { color: muted }]}>{MODES.find(item => item.key === mode)?.label}</Text></View>
        <Icon name="create-outline" size={23} color={primary} />
      </View>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <View style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
            <Text style={[styles.label, { color: text }]}>Task Title</Text>
            <TextInput testID="task-title" accessibilityLabel="Task title" value={title} onChangeText={setTitle}
              placeholder="e.g. System Architecture Design" placeholderTextColor={muted} maxLength={300} editable={!locked}
              style={[styles.input, { color: text, backgroundColor: input, borderColor: border }]} />
            <Text style={[styles.label, { color: text }]}>Description</Text>
            <TextInput testID="task-description" accessibilityLabel="Task description" value={description} onChangeText={setDescription}
              placeholder="What needs to be done?" placeholderTextColor={muted} multiline editable={!locked}
              style={[styles.input, styles.description, { color: text, backgroundColor: input, borderColor: border }]} />
            <TaskRecipientDropdown sections={recipients.sections} selectedKey={recipients.selectedKey}
              onChange={chooseRecipient} loading={recipients.loading} error={recipients.error}
              onRetry={recipients.reload} disabled={locked} />
            <View style={[styles.recipientNote, { borderColor: border }]}>
              <Icon name="information-circle-outline" size={18} color={primary} />
              <Text style={[styles.noteText, { color: muted }]}>
                {selected?.type === 'contact' ? 'This task goes to the selected contact, not to your own task list.'
                  : selected?.type === 'group' ? 'This is a shared group task. A member can pick it.' : 'This task is only for you.'}
              </Text>
            </View>
            {selected?.type === 'contact' ? <TaskReliabilityCard userId={selected.userId} /> : null}
            {selectedIsVip ? (
              <View style={styles.vipNote}>
                <VipBadge visible />
                <Text style={[styles.noteText, { color: muted }]}>This person is one of your VIP persons — priority is set to High.</Text>
              </View>
            ) : null}
          </View>
          {/* Task priority (Low | Medium | High) — works for personal, contact
              and group tasks. High tasks are sorted to the top of the
              dashboard and carry a coloured badge visible to everyone. */}
          <View style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
            <Text style={[styles.label, { color: text }]}>Priority</Text>
            <View style={styles.modeRow}>
              {TASK_PRIORITY_OPTIONS.map(option => {
                const active = priority === option.value;
                return (
                  <TouchableOpacity key={option.value} testID={`task-priority-${option.value}`}
                    accessibilityRole="radio" accessibilityLabel={`${option.label} priority`}
                    accessibilityState={{ selected: active, disabled: locked }}
                    onPress={() => setPriority(option.value)} disabled={locked}
                    style={[styles.mode, { borderColor: active ? option.color : border, backgroundColor: input }]}>
                    <Icon name={active ? 'flag' : 'flag-outline'} size={20} color={active ? option.color : muted} />
                    <Text style={[styles.modeLabel, { color: active ? option.color : muted }]}>{option.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={[styles.helper, { color: muted }]}>
              {taskPriorityMeta(priority).hint} Everyone who can see this task sees the same priority.
            </Text>
          </View>
          {/* Custom Task Privacy & Visibility Management — who, beyond
              you, can open this task. Works for personal, contact and
              group tasks alike, same as Priority above. */}
          <View style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
            <Text style={[styles.label, { color: text }]}>Task Visibility</Text>
            <Text style={[styles.helper, { color: muted }]}>Choose who can see this task.</Text>
            <TaskVisibilitySelector
              value={visibility}
              onChange={setVisibility}
              disabled={locked}
              selectedCount={visibilityUserIds.length}
              onRequestSelectPeople={() => {
                setVisibilityPickerDraft(visibilityUserIds);
                navigation.navigate('SelectVisibilityPeople');
              }}
              text={text}
              muted={muted}
              primary={primary}
              border={border}
              input={input}
            />
          </View>
          <View style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
            <Text style={[styles.label, { color: text }]}>Task type</Text>
            <View style={styles.modeRow}>{MODES.map(item => <TouchableOpacity key={item.key} testID={`task-mode-${item.key}`}
              accessibilityRole="button" accessibilityState={{ selected: mode === item.key, disabled: locked }}
              onPress={() => changeMode(item)} disabled={locked}
              style={[styles.mode, { borderColor: mode === item.key ? primary : border, backgroundColor: input }]}>
              <Icon name={item.icon} size={21} color={mode === item.key ? primary : muted} />
              <Text style={[styles.modeLabel, { color: mode === item.key ? primary : muted }]}>{item.label}</Text>
            </TouchableOpacity>)}</View>
            {mode === 'location' ? <View style={styles.scheduleChoices}>
              <Text style={[styles.label, { color: text }]}>Schedule for this place</Text>
              {['time', 'non'].map(value => <TouchableOpacity key={value} disabled={locked}
                onPress={() => setLocationSchedule(value)} accessibilityRole="radio"
                accessibilityState={{ selected: locationSchedule === value }} style={styles.scheduleOption}>
                <Icon name={locationSchedule === value ? 'radio-button-on' : 'radio-button-off'} size={22} color={primary} />
                <Text style={[styles.modeLabel, { color: text }]}>{value === 'time' ? 'Time Based (date and time)' : 'Non Time Based (date only)'}</Text>
              </TouchableOpacity>)}
            </View> : null}
            <Text style={[styles.label, { color: text }]}>Due date</Text>
            <TouchableOpacity accessibilityLabel="Choose due date" disabled={locked} onPress={() => setPicker('date')}
              style={[styles.dateField, { backgroundColor: input, borderColor: border }]}>
              <Icon name="calendar-outline" size={20} color={primary} /><Text style={[styles.dateText, { color: text }]}>{dateOnlyString(date)}</Text>
            </TouchableOpacity>
            {isTimeBased ? <>
              <Text style={[styles.label, { color: text }]}>Due time</Text>
              <TouchableOpacity accessibilityLabel="Choose due time" disabled={locked} onPress={() => setPicker('time')}
                style={[styles.dateField, { backgroundColor: input, borderColor: border }]}>
                <Icon name="time-outline" size={20} color={primary} /><Text style={[styles.dateText, { color: text }]}>
                  {formatWallTime(date)}</Text>
              </TouchableOpacity>
            </> : null}
            {isTimeBased && date.getTime() <= Date.now() ? (
              <Text style={[styles.helper, { color: '#DC2626' }]}>This due time has already passed — please choose a future time.</Text>
            ) : !isTimeBased && dateOnlyString(date) < pktTodayString() ? (
              <Text style={[styles.helper, { color: '#DC2626' }]}>This due date has already passed — please choose today or a future date.</Text>
            ) : null}
            {picker ? <View>
              <DateTimePicker value={date} mode={picker} display={Platform.OS === 'ios' ? 'spinner' : 'default'} onChange={changeDate} />
              {Platform.OS === 'ios' ? <TouchableOpacity onPress={() => setPicker(null)} style={styles.done}>
                <Text style={[styles.retry, { color: primary }]}>Done</Text></TouchableOpacity> : null}
            </View> : null}
          </View>
          {!isGroupArrival ? <View style={[styles.recurrenceBlock, { borderColor: border }]}
            pointerEvents={locked ? 'none' : 'auto'}>
            <RecurrencePicker value={recurrence} onChange={setRecurrence} date={date} disabled={locked} />
          </View> : null}
          {mode === 'location' ? <View pointerEvents={locked ? 'none' : 'auto'}>
            <LocationCard value={geofence} onChange={patch => setGeofence(current => ({ ...current, ...patch }))} navigation={navigation} arrivalMode={isGroupArrival} />
          </View> : null}
          {mode === 'location' && selected?.type === 'group' ? <View style={[styles.card, { backgroundColor: surface, borderColor: isGroupArrival ? primary : border }]}>
            <Text style={[styles.label, { color: text }]}>Select location task type</Text>
            <View style={styles.modeRow}>
              {[{ arrival: true, title: 'Arrival Alert', detail: 'Notify the owner when required members arrive.', icon: 'location' },
                { arrival: false, title: 'Pick Task', detail: 'Create a normal shared group task.', icon: 'people' }].map(option => (
                <TouchableOpacity key={option.title} disabled={locked} onPress={() => { setIsGroupArrival(option.arrival); if (!option.arrival) setRequiredMemberIds([]); }}
                  accessibilityRole="radio" accessibilityState={{ selected: isGroupArrival === option.arrival }}
                  style={[styles.typeChoice, { borderColor: isGroupArrival === option.arrival ? primary : border, backgroundColor: input }]}>
                  <View style={styles.typeChoiceTop}>
                    <Icon name={option.icon} size={20} color={isGroupArrival === option.arrival ? primary : muted} />
                    <Icon name={isGroupArrival === option.arrival ? 'radio-button-on' : 'radio-button-off'} size={19} color={primary} />
                  </View>
                  <Text style={[styles.modeLabel, { color: text }]}>{option.title}</Text>
                  <Text style={[styles.helper, { color: muted }]}>{option.detail}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {isGroupArrival ? <>
              <Text style={[styles.label, { color: text }]}>Destination name</Text>
              <TextInput value={destinationName} onChangeText={setDestinationName} editable={!locked}
                placeholder="e.g. Restaurant XYZ" placeholderTextColor={muted}
                style={[styles.input, { color: text, backgroundColor: input, borderColor: border }]} />
              <Text style={[styles.label, { color: text }]}>Destination address (optional)</Text>
              <TextInput value={destinationAddress} onChangeText={setDestinationAddress} editable={!locked}
                placeholder="Street, area, city" placeholderTextColor={muted}
                style={[styles.input, { color: text, backgroundColor: input, borderColor: border }]} />
              <Text style={[styles.helper, { color: muted }]}>Select exactly one arrival radius. Each task keeps its own radius.</Text>
              <View style={styles.modeRow}>{[100, 200, 500].map(radius => <TouchableOpacity key={radius} disabled={locked}
                onPress={() => setGeofence(current => ({ ...current, geofenceRadiusMeters: radius }))}
                accessibilityRole="radio" accessibilityState={{ selected: Number(geofence?.geofenceRadiusMeters) === radius }}
                style={[styles.mode, { borderColor: Number(geofence?.geofenceRadiusMeters) === radius ? primary : border, backgroundColor: input }]}>
                <Icon name={Number(geofence?.geofenceRadiusMeters) === radius ? 'radio-button-on' : 'radio-button-off'} size={19} color={primary} />
                <Text style={[styles.modeLabel, { color: text }]}>{radius} m</Text>
              </TouchableOpacity>)}</View>
              <Text style={[styles.label, { color: text }]}>Required members</Text>
              {members.map(member => { const id = Number(member.userId); const checked = requiredMemberIds.includes(id); return <TouchableOpacity key={`required-${id}`} disabled={locked}
                onPress={() => setRequiredMemberIds(current => checked ? current.filter(value => value !== id) : [...current, id])}
                style={styles.member} accessibilityRole="checkbox" accessibilityState={{ checked }}>
                <Icon name={checked ? 'checkbox' : 'square-outline'} size={22} color={primary} />
                <Text style={[styles.memberName, { color: text }]}>{member.name || member.firstName || 'Group member'}</Text>
                <VipBadge visible={vipUserIds.has(id)} />
                <TaskReliabilityBadge userId={id} />
              </TouchableOpacity>; })}
              {membersLoading ? <ActivityIndicator color={primary} /> : null}
              {!membersLoading && !members.length ? <Text style={[styles.helper, { color: muted }]}>No registered members are available to select.</Text> : null}

              {/* -------- Building / floor / destination stages (all optional) -------- */}
              <Text style={[styles.helper, { color: muted, marginTop: 10 }]}>
                Optional: add a building point and/or an exact final destination for a
                more precise, multi-stage arrival. Leave these unset for a simple
                one-stage arrival alert, exactly like before.
              </Text>

              <LocationCard
                value={buildingPoint}
                onChange={patch => setBuildingPoint(current => ({ ...current, ...patch }))}
                navigation={navigation}
                title="Building Point"
                radiusOptions={[25, 50, 100]}
                pickerTarget="building"
              />

              <Text style={[styles.label, { color: text }]}>Expected floor (optional)</Text>
              <TextInput value={floorLabel} onChangeText={setFloorLabel} editable={!locked}
                placeholder="e.g. 3rd Floor" placeholderTextColor={muted}
                style={[styles.input, { color: text, backgroundColor: input, borderColor: border }]} />

              <LocationCard
                value={finalDestinationPoint}
                onChange={patch => setFinalDestinationPoint(current => ({ ...current, ...patch }))}
                navigation={navigation}
                title="Final Destination"
                radiusOptions={[10, 25, 50]}
                pickerTarget="finalDestination"
              />
            </> : null}
          </View> : null}
          {/* Feature 8 — assignment method (group location tasks only) */}
          {groupId && mode === 'location' && !isGroupArrival ? (
            <View style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
              <Text style={[styles.label, { color: text }]}>Assignment Method</Text>
              <View style={styles.modeRow}>
                {[
                  { key: 'manual', label: 'Manual', detail: 'Members can pick the task', icon: 'hand-left-outline' },
                  { key: 'nearest', label: 'Nearest Member', detail: 'Offered to the closest member first', icon: 'navigate-circle-outline' },
                ].map(option => (
                  <TouchableOpacity key={option.key} disabled={locked}
                    onPress={() => setAssignmentMethod(option.key)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: assignmentMethod === option.key }}
                    style={[styles.typeChoice, { borderColor: assignmentMethod === option.key ? primary : border, backgroundColor: input }]}>
                    <View style={styles.typeChoiceTop}>
                      <Icon name={option.icon} size={20} color={assignmentMethod === option.key ? primary : muted} />
                      <Icon name={assignmentMethod === option.key ? 'radio-button-on' : 'radio-button-off'} size={19} color={primary} />
                    </View>
                    <Text style={[styles.modeLabel, { color: text }]}>{option.label}</Text>
                    <Text style={[styles.helper, { color: muted }]}>{option.detail}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {assignmentMethod === 'nearest' ? (
                <>
                  <Text style={[styles.helper, { color: muted }]}>
                    The task is offered to the nearest member with a fresh GPS location. If they decline
                    or do not respond in time, the next nearest member is asked automatically — never the
                    whole group at once.
                  </Text>
                  <Text style={[styles.label, { color: text }]}>Response time (minutes)</Text>
                  <View style={styles.modeRow}>
                    {[1, 2, 3, 5].map(minutes => (
                      <TouchableOpacity key={minutes} disabled={locked}
                        onPress={() => setResponseTimeout(String(minutes))}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: Number(responseTimeout) === minutes }}
                        style={[styles.mode, { borderColor: Number(responseTimeout) === minutes ? primary : border, backgroundColor: input }]}>
                        <Icon name={Number(responseTimeout) === minutes ? 'radio-button-on' : 'radio-button-off'} size={19} color={primary} />
                        <Text style={[styles.modeLabel, { color: text }]}>{minutes} min</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </>
              ) : null}
            </View>
          ) : null}
          {groupId ? <View style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
            <Text style={[styles.label, { color: text }]}>Mention group members (optional)</Text>
            <Text style={[styles.helper, { color: muted }]}>Mentions notify members; they do not pre-assign the shared task.</Text>
            {membersLoading ? <ActivityIndicator color={primary} /> : null}
            {membersError ? <View><Text style={styles.error}>{membersError}</Text>
              <TouchableOpacity onPress={() => setMembersRevision(value => value + 1)}><Text style={[styles.retry, { color: primary }]}>Retry members</Text></TouchableOpacity></View> : null}
            {!membersLoading && !membersError && members.length === 0 ? <Text style={[styles.helper, { color: muted }]}>No other registered members in this group.</Text> : null}
            {members.map(member => <TouchableOpacity key={member.id ?? member.userId} disabled={locked}
              onPress={() => toggleMention(Number(member.userId))} style={styles.member}
              accessibilityRole="checkbox" accessibilityState={{ checked: mentionedUserIds.includes(Number(member.userId)) }}>
              <Icon name={mentionedUserIds.includes(Number(member.userId)) ? 'checkbox' : 'square-outline'} size={22} color={primary} />
              <Text style={[styles.memberName, { color: text }]}>{member.name || member.firstName || 'Group member'}</Text>
            </TouchableOpacity>)}
          </View> : null}
          <View style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
            <Text style={[styles.label, { color: text }]}>Task Dependencies</Text>
            <Text style={[styles.helper, { color: muted }]}>This task depends on completing the following tasks first. It stays blocked until every prerequisite is done.</Text>
            {dependencyCandidatesLoading ? <ActivityIndicator color={primary} /> : null}
            {dependencyCandidatesError ? <Text style={styles.error}>{dependencyCandidatesError}</Text> : null}
            {!dependencyCandidatesLoading && !dependencyCandidatesError && dependencyCandidates.length === 0
              ? <Text style={[styles.helper, { color: muted }]}>No other tasks yet. Create the prerequisite task first, then link it here.</Text> : null}
            {dependencyCandidates.map(candidate => { const id = Number(candidate.id); const checked = selectedDependencyIds.includes(id); return <TouchableOpacity key={`dep-${id}`} disabled={locked}
              onPress={() => toggleDependency(id)} style={styles.member} accessibilityRole="checkbox" accessibilityState={{ checked }}>
              <Icon name={checked ? 'checkbox' : 'square-outline'} size={22} color={primary} />
              <Text style={[styles.memberName, { color: text }]}>{candidate.title}</Text>
              <Text style={[styles.depStatus, { color: muted }]}>{candidate.status}</Text>
            </TouchableOpacity>; })}
            {selectedDependencyIds.length > 0 ? <Text style={[styles.helper, { color: '#B45309' }]}>
              {selectedDependencyIds.length} prerequisite{selectedDependencyIds.length === 1 ? '' : 's'} selected — this task will be blocked until they are complete.</Text> : null}
          </View>
          <TouchableOpacity testID="create-task" accessibilityRole="button" accessibilityState={{ disabled: !canSubmit, busy: saving }}
            disabled={!canSubmit} onPress={submit} style={[styles.submit, { backgroundColor: canSubmit ? primary : (isDark ? '#475569' : '#94A3B8') }]}>
            {saving ? <ActivityIndicator color="#FFFFFF" /> : <Icon name="add-circle-outline" color="#FFFFFF" size={22} />}
            <Text style={styles.submitText}>{submitted ? 'Task created' : saving ? 'Saving...' : selected?.type === 'contact' ? 'Assign Task' : selected?.type === 'group' ? 'Create Group Task' : 'Create Personal Task'}</Text>
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};
const styles = StyleSheet.create({
  screen: { flex: 1 }, flex: { flex: 1 }, header: { paddingHorizontal: 20, paddingVertical: 16, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, gap: 12 },
  back: { paddingVertical: 8, paddingRight: 10 }, headerCopy: { flex: 1 }, heading: { fontSize: 21, fontWeight: '800' }, subheading: { fontSize: 12, marginTop: 2 },
  content: { padding: 16, paddingBottom: 32, width: '100%', maxWidth: 720, alignSelf: 'center', gap: 16 },
  card: { padding: 18, borderRadius: 16, borderWidth: 1 }, label: { fontSize: 14, fontWeight: '700', marginBottom: 9 },
  input: { minHeight: 48, borderRadius: 11, borderWidth: 1, paddingHorizontal: 13, fontSize: 14, marginBottom: 20 },
  description: { height: 100, paddingTop: 12, paddingBottom: 12, textAlignVertical: 'top' },
  recipientNote: { flexDirection: 'row', gap: 9, borderTopWidth: 1, paddingTop: 13, alignItems: 'flex-start' }, noteText: { flex: 1, lineHeight: 18, fontSize: 12 },
  vipNote: { flexDirection: 'row', gap: 9, alignItems: 'center', marginTop: 10 },
  modeRow: { flexDirection: 'row', gap: 8, marginBottom: 22 }, mode: { flex: 1, borderRadius: 11, borderWidth: 1, paddingVertical: 12, paddingHorizontal: 6, alignItems: 'center', gap: 6 },
  modeLabel: { fontSize: 12, fontWeight: '600', textAlign: 'center' }, scheduleChoices: { marginBottom: 18 }, scheduleOption: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 10 },
  typeChoice: { flex: 1, borderRadius: 11, borderWidth: 1, padding: 10, gap: 7 }, typeChoiceTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  dateField: { minHeight: 48, borderWidth: 1, borderRadius: 11, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 13, marginBottom: 16 }, dateText: { fontSize: 14 },
  done: { alignSelf: 'flex-end' }, retry: { fontWeight: '700', paddingVertical: 10 }, helper: { fontSize: 12, lineHeight: 19, marginBottom: 10 },
  member: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11 }, memberName: { fontSize: 14, flex: 1 }, error: { color: '#DC2626', fontSize: 12, lineHeight: 18 },
  recurrenceBlock: { borderTopWidth: 1, paddingTop: 16, marginBottom: 4 },
  depStatus: { fontSize: 12, fontWeight: '600' },
  submit: { minHeight: 54, borderRadius: 12, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 9 },
  submitText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
});
export default AddTaskForm;
