import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/ionicons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useFocusEffect } from '@react-navigation/native';

import { useTheme } from '../../context/ThemeContext';
import { putJson } from '../../services/locationApi';
import { apiClient } from '../../utils/apiClient';
import LocationCard from '../../components/LocationCard';
import TaskDependenciesCard from '../../components/TaskDependenciesCard';
import TaskPrioritySelector from '../../components/TaskPrioritySelector';
import { TaskReliabilityBadge } from '../../components/TaskReliabilityCard';
import { takePickedLocation } from '../../services/locationPicker';
import { DEFAULT_GEOFENCE_RADIUS_METERS } from '../../services/location';
import { getArrivalStatus } from '../../services/groupArrival';
import { pktNowWall, pktTodayString, formatWallTime, wallTimeString } from '../../utils/appTime';
import { dateOnlyString, parseTaskDate } from '../../utils/taskDates';

/**
 * Edit a LOCATION BASED task.
 *
 * Same three-radio family as the Add screens. Carries the task through from
 * whichever screen the user arrived from, so nothing typed is lost when
 * switching between task types.
 */
const goToLogin = navigation => {
  navigation.reset({
    index: 0,
    routes: [
      {
        name: 'AuthStack',
        state: {
          routes: [{ name: 'Login' }],
        },
      },
    ],
  });
};

const EditTaskLocationBased = ({ navigation, route }) => {
  const { theme } = useTheme();

  const task = route?.params?.task;

  // IsGroupArrival itself is never edited here (converting a task between a
  // plain group task and an arrival task is a bigger structural change the
  // backend does not support) — but every OTHER arrival detail is, mirroring
  // AddTaskForm exactly so Edit shows the same things Add let the creator set.
  const isGroupArrival = task?.isGroupArrival === true;

  const [title, setTitle] = useState(task?.title || '');
  const [description, setDescription] = useState(task?.description || '');
  // Task priority (Low | Medium | High) — per task, personal or group.
  const [priority, setPriority] = useState(task?.priority || 'Medium');
  const [loading, setLoading] = useState(false);

  // Prefilled from the task's saved place, editable here.
  const [geofence, setGeofence] = useState({
    latitude: task?.latitude ?? task?.Latitude ?? null,
    longitude: task?.longitude ?? task?.Longitude ?? null,
    accuracy: null,
    geofenceRadiusMeters:
      task?.geofenceRadiusMeters ??
      task?.GeofenceRadiusMeters ??
      DEFAULT_GEOFENCE_RADIUS_METERS,
    geofenceEnabled: task?.geofenceEnabled ?? task?.GeofenceEnabled ?? true,
  });

  // -------- Schedule for this place (Time Based / Non Time Based) --------
  // Was previously missing from this screen entirely — every edit silently
  // discarded the task's due date/time. Mirrors AddTaskForm exactly.
  const [locationSchedule, setLocationSchedule] = useState(() =>
    (task?.isTimeBased ?? task?.IsTimeBased) ? 'time' : 'non');
  const [date, setDate] = useState(() => {
    const parsed = parseTaskDate(
      task?.dueDate ?? task?.DueDate,
      task?.dueTime ?? task?.DueTime,
    );
    return Number.isNaN(parsed.getTime()) ? pktNowWall() : parsed;
  });
  const [picker, setPicker] = useState(null);
  const isTimeBased = locationSchedule === 'time';

  // -------- Group arrival — building / floor / destination stages --------
  // All loaded fresh from the server on mount (below), since the partial
  // `task` object handed over by navigation does not carry these.
  const [destinationName, setDestinationName] = useState('');
  const [destinationAddress, setDestinationAddress] = useState('');
  const [requiredMemberIds, setRequiredMemberIds] = useState([]);
  const [buildingPoint, setBuildingPoint] = useState({
    latitude: null, longitude: null, geofenceRadiusMeters: 50, geofenceEnabled: false,
  });
  const [finalDestinationPoint, setFinalDestinationPoint] = useState({
    latitude: null, longitude: null, geofenceRadiusMeters: 25, geofenceEnabled: false,
  });
  const [floorLabel, setFloorLabel] = useState('');
  const [viewerUserId, setViewerUserId] = useState(null);
  const [members, setMembers] = useState([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState('');
  const [detailsLoading, setDetailsLoading] = useState(isGroupArrival);
  const [detailsError, setDetailsError] = useState('');

  const hasPlace = geofence.latitude !== null && geofence.longitude !== null;

  // Collect the spot chosen on the map when we come back into focus —
  // routed by which LocationCard opened the picker (destination / building /
  // final destination), same pattern as AddTaskForm.
  useFocusEffect(
    useCallback(() => {
      const picked = takePickedLocation();

      if (!picked) {
        return;
      }

      if (picked.target === 'building') {
        setBuildingPoint(current => ({ ...current, ...picked }));
        return;
      }

      if (picked.target === 'finalDestination') {
        setFinalDestinationPoint(current => ({ ...current, ...picked }));
        return;
      }

      setGeofence(current => ({ ...current, ...picked }));
    }, []),
  );

  // Full current arrival details — the partial task object navigation
  // carries does not include destination name/address, required members,
  // or the building/floor/destination fields, so this task fetches them.
  useEffect(() => {
    if (!isGroupArrival || !task?.id) {
      return;
    }

    let active = true;

    (async () => {
      setDetailsLoading(true);
      setDetailsError('');

      try {
        const result = await getArrivalStatus(task.id);

        if (!result?.success || !result?.data) {
          throw new Error(result?.message || 'Could not load arrival details.');
        }

        if (!active) {
          return;
        }

        const data = result.data;

        setDestinationName(data.destinationName || '');
        setDestinationAddress(data.destinationAddress || '');
        setRequiredMemberIds((data.members || []).map(member => Number(member.userId)));
        setViewerUserId(data.viewerUserId ?? null);

        setGeofence(current => ({
          ...current,
          latitude: data.latitude ?? current.latitude,
          longitude: data.longitude ?? current.longitude,
          geofenceRadiusMeters: data.geofenceRadiusMeters ?? current.geofenceRadiusMeters,
        }));

        setBuildingPoint({
          latitude: data.buildingLatitude ?? null,
          longitude: data.buildingLongitude ?? null,
          geofenceRadiusMeters: data.buildingGeofenceRadiusMeters || 50,
          geofenceEnabled: data.hasBuildingStage === true,
        });

        setFinalDestinationPoint({
          latitude: data.destinationLatitude ?? null,
          longitude: data.destinationLongitude ?? null,
          geofenceRadiusMeters: data.destinationGeofenceRadiusMeters || 25,
          geofenceEnabled: data.hasDestinationStage === true,
        });

        setFloorLabel(data.floorLabel || '');
      } catch (failure) {
        if (active) {
          setDetailsError(failure?.message || 'Could not load arrival details.');
        }
      } finally {
        if (active) {
          setDetailsLoading(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [isGroupArrival, task?.id]);

  // The full group roster, so a member can be ADDED as required, not just
  // removed — same endpoint and shape AddTaskForm already uses.
  useEffect(() => {
    if (!isGroupArrival || !task?.groupId) {
      return;
    }

    let active = true;
    const controller = new AbortController();
    setMembersLoading(true);
    setMembersError('');

    (async () => {
      try {
        const response = await apiClient(`/Managment/group/${task.groupId}/members`, { signal: controller.signal });

        if (!response?.success || !Array.isArray(response?.data?.members)) {
          throw new Error('Group members could not be loaded.');
        }

        const eligible = response.data.members.filter(member => member.isRegistered !== false &&
          Number.isSafeInteger(Number(member.userId)) && Number(member.userId) > 0 &&
          (viewerUserId == null || Number(member.userId) !== Number(viewerUserId)));

        if (!active) {
          return;
        }

        setMembers(eligible);
      } catch (failure) {
        if (active) {
          setMembersError(failure.message || 'Group members could not be loaded.');
        }
      } finally {
        if (active) {
          setMembersLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [isGroupArrival, task?.groupId, viewerUserId]);

  // ---------------------------------------------------------------- theme

  const textColor = theme.text || '#0F172A';
  const subTextColor = theme.subText || '#64748B';
  const primaryColor = theme.primary || '#0EA5E9';
  const borderClr = theme.border || '#E2E8F0';

  const isDark = theme.bg === '#000000' || theme.bg === '#0F172A';

  const cardBg = theme.card || (isDark ? '#1E293B' : '#FFFFFF');

  const inputBg = theme.inputBg || (isDark ? '#0F172A' : '#F8FAFC');

  // ------------------------------------------------- type switching

  // Whatever is on screen now travels with the user, so switching type
  // never loses edits.
  const carriedTask = {
    ...task,
    title,
    description,
  };

  const switchToTimeBased = () => {
    navigation.navigate('EditTaskTimeBased', { task: carriedTask });
  };

  const switchToNonTimeBased = () => {
    navigation.navigate('EditTaskNonTimeBased', { task: carriedTask });
  };

  const changeDate = (event, value) => {
    if (Platform.OS === 'android' || event?.type === 'dismissed') {
      setPicker(null);
    }
    if (!value || event?.type === 'dismissed') {
      return;
    }
    setDate(previous => {
      const next = new Date(previous);
      if (picker === 'date') {
        next.setFullYear(value.getFullYear(), value.getMonth(), value.getDate());
      } else {
        next.setHours(value.getHours(), value.getMinutes(), 0, 0);
      }
      return next;
    });
  };

  // ---------------------------------------------------------------- save

  const saveTask = async () => {
    if (!task?.id) {
      Alert.alert('Error', 'This task could not be loaded.');
      return;
    }

    if (!title.trim()) {
      Alert.alert('Missing Title', 'Please enter a task title.');
      return;
    }

    if (!description.trim()) {
      Alert.alert('Missing Description', 'Please enter a task description.');
      return;
    }

    if (!hasPlace) {
      Alert.alert(
        'Set a Reminder Place',
        'Tap "Use my current location" so the task knows where to remind you.',
      );
      return;
    }

    if (isGroupArrival && requiredMemberIds.length === 0) {
      Alert.alert('Select required members', 'Choose at least one other registered group member who must arrive.');
      return;
    }

    if (isGroupArrival && ![100, 200, 500].includes(Number(geofence.geofenceRadiusMeters))) {
      Alert.alert('Choose a radius', 'Arrival tasks need a radius of 100, 200, or 500 metres.');
      return;
    }

    if (isTimeBased && date.getTime() <= Date.now()) {
      Alert.alert('Due time has passed', 'Please choose a future date and time for this task.');
      return;
    }

    if (!isTimeBased && dateOnlyString(date) < pktTodayString()) {
      Alert.alert('Due date has passed', 'Please choose today or a future date for this task.');
      return;
    }

    try {
      setLoading(true);

      const data = await putJson(`/Managment/${task.id}`, {
        title: title.trim(),
        description: description.trim(),
        priority,

        dueDate: dateOnlyString(date),
        dueTime: isTimeBased ? wallTimeString(date) : null,
        isTimeBased,

        latitude: geofence.latitude,
        longitude: geofence.longitude,
        geofenceRadiusMeters: geofence.geofenceRadiusMeters,
        geofenceEnabled: geofence.geofenceEnabled && hasPlace,

        // -------- Group arrival — building / floor / destination stages --------
        ...(isGroupArrival ? {
          destinationName: destinationName.trim() || title.trim(),
          destinationAddress: destinationAddress.trim(),
          requiredMemberIds,
          buildingLatitude: buildingPoint.latitude,
          buildingLongitude: buildingPoint.longitude,
          buildingGeofenceRadiusMeters: buildingPoint.geofenceRadiusMeters,
          destinationLatitude: finalDestinationPoint.latitude,
          destinationLongitude: finalDestinationPoint.longitude,
          destinationGeofenceRadiusMeters: finalDestinationPoint.geofenceRadiusMeters,
          floorLabel: floorLabel.trim(),
        } : {}),
      });

      if (!data?.success) {
        throw new Error(data?.message || 'Failed to update task.');
      }

      Alert.alert('Updated', data.message || 'Task updated successfully.', [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
    } catch (error) {
      if (error?.isSessionExpired) {
        Alert.alert('Session Expired', 'Please login again.', [
          { text: 'OK', onPress: () => goToLogin(navigation) },
        ]);
        return;
      }

      if (error?.kind === 'network') {
        Alert.alert('Connection Error', 'Could not reach the server.');
        return;
      }

      Alert.alert('Error', error?.message || 'Failed to update task.');
    } finally {
      setLoading(false);
    }
  };

  // ---------------------------------------------------------------- ui

  const canSubmit =
    !loading && !detailsLoading && Boolean(title.trim()) && Boolean(description.trim()) && hasPlace &&
    (!isGroupArrival || requiredMemberIds.length > 0);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]}>
      <StatusBar
        barStyle={isDark ? 'light-content' : 'dark-content'}
        backgroundColor={theme.bg}
      />

      {/* ---------------------------------------------------- HEADER */}
      <View
        style={[
          styles.header,
          { backgroundColor: theme.bg, borderBottomColor: borderClr },
        ]}
      >
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backBtn}
          activeOpacity={0.7}
        >
          <Icon name="arrow-back" size={24} color={textColor} />
        </TouchableOpacity>

        <View
          style={[
            styles.headerBox,
            { backgroundColor: theme.headerBox || inputBg },
          ]}
        >
          <Text style={[styles.headerText, { color: textColor }]}>
            Edit Task
          </Text>
        </View>

        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* ---------------------------------------- TASK TYPE RADIOS */}
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderClr }]}>
          <Text style={[styles.label, { color: textColor }]}>Task Type</Text>

          <View style={styles.radioContainer}>
            {/* (1) TIME BASED */}
            <TouchableOpacity
              style={[styles.radioItem, { borderColor: borderClr, opacity: isGroupArrival ? 0.5 : 1 }]}
              onPress={switchToTimeBased}
              activeOpacity={0.7}
              disabled={loading || isGroupArrival}
            >
              <View style={[styles.radioOuter, { borderColor: subTextColor }]} />

              <View style={styles.radioTextWrapper}>
                <Text style={[styles.radioLabelText, { color: textColor }]}>
                  Time Based
                </Text>

                <Text style={[styles.radioSubLabelText, { color: subTextColor }]}>
                  Set precise date & time
                </Text>
              </View>

              <Icon name="time-outline" size={18} color={subTextColor} />
            </TouchableOpacity>

            {/* (2) NON-TIME BASED */}
            <TouchableOpacity
              style={[styles.radioItem, { borderColor: borderClr, opacity: isGroupArrival ? 0.5 : 1 }]}
              onPress={switchToNonTimeBased}
              activeOpacity={0.7}
              disabled={loading || isGroupArrival}
            >
              <View style={[styles.radioOuter, { borderColor: subTextColor }]} />

              <View style={styles.radioTextWrapper}>
                <Text style={[styles.radioLabelText, { color: textColor }]}>
                  Non-Time Based
                </Text>

                <Text style={[styles.radioSubLabelText, { color: subTextColor }]}>
                  Full-day task with due date only
                </Text>
              </View>

              <Icon name="calendar-outline" size={18} color={subTextColor} />
            </TouchableOpacity>

            {/* (3) LOCATION BASED — active */}
            <TouchableOpacity
              style={[
                styles.radioItem,
                {
                  borderColor: primaryColor,
                  backgroundColor: `${primaryColor}18`,
                },
              ]}
              activeOpacity={1}
            >
              <View style={[styles.radioOuter, { borderColor: primaryColor }]}>
                <View
                  style={[styles.radioInner, { backgroundColor: primaryColor }]}
                />
              </View>

              <View style={styles.radioTextWrapper}>
                <Text style={[styles.radioLabelText, { color: textColor }]}>
                  Location Based
                </Text>

                <Text style={[styles.radioSubLabelText, { color: subTextColor }]}>
                  Remind me when I arrive at a place
                </Text>
              </View>

              <Icon name="location-outline" size={18} color={primaryColor} />
            </TouchableOpacity>
          </View>
        </View>

        {/* ---------------------------------- SCHEDULE FOR THIS PLACE */}
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderClr }]}>
          <Text style={[styles.label, { color: textColor }]}>Schedule for this place</Text>

          {['time', 'non'].map(value => (
            <TouchableOpacity
              key={value}
              disabled={loading}
              onPress={() => setLocationSchedule(value)}
              accessibilityRole="radio"
              accessibilityState={{ selected: locationSchedule === value }}
              style={styles.scheduleOption}
            >
              <Icon
                name={locationSchedule === value ? 'radio-button-on' : 'radio-button-off'}
                size={22}
                color={primaryColor}
              />
              <Text style={[styles.radioLabelText, { color: textColor }]}>
                {value === 'time' ? 'Time Based (date and time)' : 'Non Time Based (date only)'}
              </Text>
            </TouchableOpacity>
          ))}

          <Text style={[styles.label, { color: textColor, marginTop: 10 }]}>Due date</Text>
          <TouchableOpacity
            accessibilityLabel="Choose due date"
            disabled={loading}
            onPress={() => setPicker('date')}
            style={[styles.dateField, { backgroundColor: inputBg, borderColor: borderClr }]}
          >
            <Icon name="calendar-outline" size={20} color={primaryColor} />
            <Text style={[styles.dateText, { color: textColor }]}>{dateOnlyString(date)}</Text>
          </TouchableOpacity>

          {isTimeBased ? (
            <>
              <Text style={[styles.label, { color: textColor, marginTop: 10 }]}>Due time</Text>
              <TouchableOpacity
                accessibilityLabel="Choose due time"
                disabled={loading}
                onPress={() => setPicker('time')}
                style={[styles.dateField, { backgroundColor: inputBg, borderColor: borderClr }]}
              >
                <Icon name="time-outline" size={20} color={primaryColor} />
                <Text style={[styles.dateText, { color: textColor }]}>{formatWallTime(date)}</Text>
              </TouchableOpacity>
            </>
          ) : null}

          {isTimeBased && date.getTime() <= Date.now() ? (
            <Text style={[styles.helper, { color: '#DC2626', marginTop: 8 }]}>
              This due time has already passed — please choose a future time.
            </Text>
          ) : !isTimeBased && dateOnlyString(date) < pktTodayString() ? (
            <Text style={[styles.helper, { color: '#DC2626', marginTop: 8 }]}>
              This due date has already passed — please choose today or a future date.
            </Text>
          ) : null}

          {picker ? (
            <View>
              <DateTimePicker
                value={date}
                mode={picker}
                display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                onChange={changeDate}
              />
              {Platform.OS === 'ios' ? (
                <TouchableOpacity onPress={() => setPicker(null)} style={styles.doneBtn}>
                  <Text style={[styles.doneBtnText, { color: primaryColor }]}>Done</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
        </View>

        {/* --------------------------------------------------- TITLE */}
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderClr }]}>
          <Text style={[styles.label, { color: textColor }]}>Task Title</Text>

          <TextInput
            style={[
              styles.input,
              { backgroundColor: inputBg, borderColor: borderClr, color: textColor },
            ]}
            value={title}
            onChangeText={setTitle}
            placeholder="Task title"
            placeholderTextColor={subTextColor}
            editable={!loading}
          />
        </View>

        {/* --------------------------------------------- DESCRIPTION */}
        <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderClr }]}>
          <Text style={[styles.label, { color: textColor }]}>Description</Text>

          <TextInput
            style={[
              styles.descriptionInput,
              { backgroundColor: inputBg, borderColor: borderClr, color: textColor },
            ]}
            value={description}
            onChangeText={setDescription}
            placeholder="What needs to be done at this place?"
            placeholderTextColor={subTextColor}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
            editable={!loading}
          />
        </View>

        {/* -------------------------------------------- PRIORITY */}
        <TaskPrioritySelector
          value={priority}
          onChange={setPriority}
          disabled={loading}
          cardBg={cardBg}
          inputBg={inputBg}
          borderColor={borderClr}
          textColor={textColor}
          subTextColor={subTextColor}
        />

        {/* --------------------------------------------- THE PLACE */}
        <LocationCard
          value={geofence}
          onChange={setGeofence}
          navigation={navigation}
          arrivalMode={isGroupArrival}
        />

        {/* ---------------------------------- GROUP ARRIVAL DETAILS ---------------------------------- */}
        {isGroupArrival ? (
          <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderClr }]}>
            <Text style={[styles.label, { color: textColor }]}>Arrival Alert</Text>
            <Text style={[styles.helper, { color: subTextColor }]}>
              This is a group arrival task — required members are notified to
              arrive, and the creator is alerted once everyone has.
            </Text>

            {detailsError ? (
              <Text style={[styles.helper, { color: '#DC2626' }]}>{detailsError}</Text>
            ) : null}

            {detailsLoading ? (
              <ActivityIndicator color={primaryColor} />
            ) : (
              <>
                <Text style={[styles.label, { color: textColor }]}>Destination name</Text>
                <TextInput
                  value={destinationName}
                  onChangeText={setDestinationName}
                  editable={!loading}
                  placeholder="e.g. Conference Room"
                  placeholderTextColor={subTextColor}
                  style={[styles.input, { color: textColor, backgroundColor: inputBg, borderColor: borderClr }]}
                />

                <Text style={[styles.label, { color: textColor, marginTop: 14 }]}>Destination address (optional)</Text>
                <TextInput
                  value={destinationAddress}
                  onChangeText={setDestinationAddress}
                  editable={!loading}
                  placeholder="Street, area, city"
                  placeholderTextColor={subTextColor}
                  style={[styles.input, { color: textColor, backgroundColor: inputBg, borderColor: borderClr }]}
                />

                <Text style={[styles.label, { color: textColor, marginTop: 14 }]}>Required members</Text>
                {members.map(member => {
                  const id = Number(member.userId);
                  const checked = requiredMemberIds.includes(id);
                  return (
                    <TouchableOpacity
                      key={`required-${id}`}
                      disabled={loading}
                      onPress={() => setRequiredMemberIds(current =>
                        checked ? current.filter(value => value !== id) : [...current, id])}
                      style={styles.member}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                    >
                      <Icon name={checked ? 'checkbox' : 'square-outline'} size={22} color={primaryColor} />
                      <Text style={[styles.memberName, { color: textColor }]}>
                        {member.name || member.firstName || 'Group member'}
                      </Text>
                      <TaskReliabilityBadge userId={id} />
                    </TouchableOpacity>
                  );
                })}
                {membersLoading ? <ActivityIndicator color={primaryColor} /> : null}
                {membersError ? <Text style={[styles.helper, { color: '#DC2626' }]}>{membersError}</Text> : null}
                {!membersLoading && !members.length ? (
                  <Text style={[styles.helper, { color: subTextColor }]}>No registered members are available to select.</Text>
                ) : null}

                <Text style={[styles.helper, { color: subTextColor, marginTop: 10 }]}>
                  Optional: add a building point and/or an exact final destination for a
                  more precise, multi-stage arrival. Leave these unset for a simple
                  one-stage arrival alert.
                </Text>

                <LocationCard
                  value={buildingPoint}
                  onChange={patch => setBuildingPoint(current => ({ ...current, ...patch }))}
                  navigation={navigation}
                  title="Building Point"
                  radiusOptions={[25, 50, 100]}
                  pickerTarget="building"
                />

                <Text style={[styles.label, { color: textColor }]}>Expected floor (optional)</Text>
                <TextInput
                  value={floorLabel}
                  onChangeText={setFloorLabel}
                  editable={!loading}
                  placeholder="e.g. 3rd Floor"
                  placeholderTextColor={subTextColor}
                  style={[styles.input, { color: textColor, backgroundColor: inputBg, borderColor: borderClr }]}
                />

                <LocationCard
                  value={finalDestinationPoint}
                  onChange={patch => setFinalDestinationPoint(current => ({ ...current, ...patch }))}
                  navigation={navigation}
                  title="Final Destination"
                  radiusOptions={[10, 25, 50]}
                  pickerTarget="finalDestination"
                />
              </>
            )}
          </View>
        ) : null}

        {/* Task 4 — dependencies (same shared card as the task screens) */}
        <TaskDependenciesCard taskId={task?.id} task={task} groupId={task?.groupId} />

        {/* ---------------------------------------------- SAVE BTNS */}
        <View style={styles.btnRow}>
          <TouchableOpacity
            style={[styles.btn, styles.cancelBtn, { borderColor: borderClr }]}
            onPress={() => navigation.goBack()}
            disabled={loading}
            activeOpacity={0.8}
          >
            <Text style={[styles.btnText, { color: subTextColor }]}>CANCEL</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.btn,
              styles.submitBtn,
              { backgroundColor: primaryColor },
              !canSubmit && styles.btnDisabled,
            ]}
            onPress={saveTask}
            disabled={!canSubmit}
            activeOpacity={0.8}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <Text style={styles.submitBtnText}>SAVE CHANGES</Text>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },

  backBtn: {
    padding: 4,
  },

  headerBox: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 20,
  },

  headerText: {
    fontSize: 15,
    fontWeight: '700',
  },

  headerSpacer: {
    width: 32,
  },

  content: {
    padding: 16,
    paddingBottom: 40,
  },

  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 14,
  },

  label: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 10,
  },

  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
  },

  descriptionInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    minHeight: 96,
  },

  helper: {
    fontSize: 12,
    lineHeight: 18,
    marginBottom: 10,
  },

  scheduleOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },

  dateField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },

  dateText: {
    fontSize: 14,
    fontWeight: '600',
  },

  doneBtn: {
    alignSelf: 'flex-end',
  },

  doneBtnText: {
    fontWeight: '700',
    paddingVertical: 10,
  },

  member: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
  },

  memberName: {
    fontSize: 14,
    flex: 1,
  },

  radioContainer: {
    marginTop: 2,
  },

  radioItem: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    marginBottom: 10,
  },

  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },

  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },

  radioTextWrapper: {
    flex: 1,
  },

  radioLabelText: {
    fontSize: 14,
    fontWeight: '700',
  },

  radioSubLabelText: {
    fontSize: 11.5,
    marginTop: 3,
  },

  btnRow: {
    flexDirection: 'row',
    marginTop: 6,
  },

  btn: {
    flex: 1,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 15,
  },

  cancelBtn: {
    borderWidth: 1,
    marginRight: 10,
    backgroundColor: 'transparent',
  },

  submitBtn: {
    borderWidth: 0,
  },

  btnDisabled: {
    opacity: 0.5,
  },

  btnText: {
    fontSize: 14,
    fontWeight: '700',
  },

  submitBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
});

export default EditTaskLocationBased;






































// import React, { useState } from 'react';
// import {
//   ActivityIndicator,
//   Alert,
//   SafeAreaView,
//   ScrollView,
//   StatusBar,
//   StyleSheet,
//   Text,
//   TextInput,
//   TouchableOpacity,
//   View,
// } from 'react-native';
// import Icon from '@react-native-vector-icons/ionicons';

// import { useTheme } from '../../context/ThemeContext';
// import { putJson } from '../../services/locationApi';
// import LocationCard from '../../components/LocationCard';
// import { DEFAULT_GEOFENCE_RADIUS_METERS } from '../../services/location';

// /**
//  * Edit a LOCATION BASED task.
//  *
//  * Same three-radio family as the Add screens. Carries the task through from
//  * whichever screen the user arrived from, so nothing typed is lost when
//  * switching between task types.
//  */
// const goToLogin = navigation => {
//   navigation.reset({
//     index: 0,
//     routes: [
//       {
//         name: 'AuthStack',
//         state: {
//           routes: [{ name: 'Login' }],
//         },
//       },
//     ],
//   });
// };

// const EditTaskLocationBased = ({ navigation, route }) => {
//   const { theme } = useTheme();

//   const task = route?.params?.task;

//   const [title, setTitle] = useState(task?.title || '');
//   const [description, setDescription] = useState(task?.description || '');
//   const [loading, setLoading] = useState(false);

//   // Prefilled from the task's saved place, editable here.
//   const [geofence, setGeofence] = useState({
//     latitude: task?.latitude ?? task?.Latitude ?? null,
//     longitude: task?.longitude ?? task?.Longitude ?? null,
//     accuracy: null,
//     geofenceRadiusMeters:
//       task?.geofenceRadiusMeters ??
//       task?.GeofenceRadiusMeters ??
//       DEFAULT_GEOFENCE_RADIUS_METERS,
//     geofenceEnabled: task?.geofenceEnabled ?? task?.GeofenceEnabled ?? true,
//   });

//   const hasPlace = geofence.latitude !== null && geofence.longitude !== null;

//   // ---------------------------------------------------------------- theme

//   const textColor = theme.text || '#0F172A';
//   const subTextColor = theme.subText || '#64748B';
//   const primaryColor = theme.primary || '#0EA5E9';
//   const borderClr = theme.border || '#E2E8F0';

//   const isDark = theme.bg === '#000000' || theme.bg === '#0F172A';

//   const cardBg = theme.card || (isDark ? '#1E293B' : '#FFFFFF');

//   const inputBg = theme.inputBg || (isDark ? '#0F172A' : '#F8FAFC');

//   // ------------------------------------------------- type switching

//   // Whatever is on screen now travels with the user, so switching type
//   // never loses edits.
//   const carriedTask = {
//     ...task,
//     title,
//     description,
//   };

//   const switchToTimeBased = () => {
//     navigation.navigate('EditTaskTimeBased', { task: carriedTask });
//   };

//   const switchToNonTimeBased = () => {
//     navigation.navigate('EditTaskNonTimeBased', { task: carriedTask });
//   };

//   // ---------------------------------------------------------------- save

//   const saveTask = async () => {
//     if (!task?.id) {
//       Alert.alert('Error', 'This task could not be loaded.');
//       return;
//     }

//     if (!title.trim()) {
//       Alert.alert('Missing Title', 'Please enter a task title.');
//       return;
//     }

//     if (!description.trim()) {
//       Alert.alert('Missing Description', 'Please enter a task description.');
//       return;
//     }

//     if (!hasPlace) {
//       Alert.alert(
//         'Set a Reminder Place',
//         'Tap "Use my current location" so the task knows where to remind you.',
//       );
//       return;
//     }

//     try {
//       setLoading(true);

//       const data = await putJson(`/Managment/${task.id}`, {
//         title: title.trim(),
//         description: description.trim(),

//         // Location based: no date, no time — the place is the trigger.
//         dueDate: null,
//         dueTime: null,
//         isTimeBased: false,

//         latitude: geofence.latitude,
//         longitude: geofence.longitude,
//         geofenceRadiusMeters: geofence.geofenceRadiusMeters,
//         geofenceEnabled: geofence.geofenceEnabled && hasPlace,
//       });

//       if (!data?.success) {
//         throw new Error(data?.message || 'Failed to update task.');
//       }

//       Alert.alert('Updated', data.message || 'Task updated successfully.', [
//         { text: 'OK', onPress: () => navigation.goBack() },
//       ]);
//     } catch (error) {
//       if (error?.isSessionExpired) {
//         Alert.alert('Session Expired', 'Please login again.', [
//           { text: 'OK', onPress: () => goToLogin(navigation) },
//         ]);
//         return;
//       }

//       if (error?.kind === 'network') {
//         Alert.alert('Connection Error', 'Could not reach the server.');
//         return;
//       }

//       Alert.alert('Error', error?.message || 'Failed to update task.');
//     } finally {
//       setLoading(false);
//     }
//   };

//   // ---------------------------------------------------------------- ui

//   const canSubmit =
//     !loading && Boolean(title.trim()) && Boolean(description.trim()) && hasPlace;

//   return (
//     <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]}>
//       <StatusBar
//         barStyle={isDark ? 'light-content' : 'dark-content'}
//         backgroundColor={theme.bg}
//       />

//       {/* ---------------------------------------------------- HEADER */}
//       <View
//         style={[
//           styles.header,
//           { backgroundColor: theme.bg, borderBottomColor: borderClr },
//         ]}
//       >
//         <TouchableOpacity
//           onPress={() => navigation.goBack()}
//           style={styles.backBtn}
//           activeOpacity={0.7}
//         >
//           <Icon name="arrow-back" size={24} color={textColor} />
//         </TouchableOpacity>

//         <View
//           style={[
//             styles.headerBox,
//             { backgroundColor: theme.headerBox || inputBg },
//           ]}
//         >
//           <Text style={[styles.headerText, { color: textColor }]}>
//             Edit Task
//           </Text>
//         </View>

//         <View style={styles.headerSpacer} />
//       </View>

//       <ScrollView
//         contentContainerStyle={styles.content}
//         showsVerticalScrollIndicator={false}
//       >
//         {/* ---------------------------------------- TASK TYPE RADIOS */}
//         <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderClr }]}>
//           <Text style={[styles.label, { color: textColor }]}>Task Type</Text>

//           <View style={styles.radioContainer}>
//             {/* (1) TIME BASED */}
//             <TouchableOpacity
//               style={[styles.radioItem, { borderColor: borderClr }]}
//               onPress={switchToTimeBased}
//               activeOpacity={0.7}
//               disabled={loading}
//             >
//               <View style={[styles.radioOuter, { borderColor: subTextColor }]} />

//               <View style={styles.radioTextWrapper}>
//                 <Text style={[styles.radioLabelText, { color: textColor }]}>
//                   Time Based
//                 </Text>

//                 <Text style={[styles.radioSubLabelText, { color: subTextColor }]}>
//                   Set precise date & time
//                 </Text>
//               </View>

//               <Icon name="time-outline" size={18} color={subTextColor} />
//             </TouchableOpacity>

//             {/* (2) NON-TIME BASED */}
//             <TouchableOpacity
//               style={[styles.radioItem, { borderColor: borderClr }]}
//               onPress={switchToNonTimeBased}
//               activeOpacity={0.7}
//               disabled={loading}
//             >
//               <View style={[styles.radioOuter, { borderColor: subTextColor }]} />

//               <View style={styles.radioTextWrapper}>
//                 <Text style={[styles.radioLabelText, { color: textColor }]}>
//                   Non-Time Based
//                 </Text>

//                 <Text style={[styles.radioSubLabelText, { color: subTextColor }]}>
//                   Full-day task with due date only
//                 </Text>
//               </View>

//               <Icon name="calendar-outline" size={18} color={subTextColor} />
//             </TouchableOpacity>

//             {/* (3) LOCATION BASED — active */}
//             <TouchableOpacity
//               style={[
//                 styles.radioItem,
//                 {
//                   borderColor: primaryColor,
//                   backgroundColor: `${primaryColor}18`,
//                 },
//               ]}
//               activeOpacity={1}
//             >
//               <View style={[styles.radioOuter, { borderColor: primaryColor }]}>
//                 <View
//                   style={[styles.radioInner, { backgroundColor: primaryColor }]}
//                 />
//               </View>

//               <View style={styles.radioTextWrapper}>
//                 <Text style={[styles.radioLabelText, { color: textColor }]}>
//                   Location Based
//                 </Text>

//                 <Text style={[styles.radioSubLabelText, { color: subTextColor }]}>
//                   Remind me when I arrive at a place
//                 </Text>
//               </View>

//               <Icon name="location-outline" size={18} color={primaryColor} />
//             </TouchableOpacity>
//           </View>
//         </View>

//         {/* --------------------------------------------------- TITLE */}
//         <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderClr }]}>
//           <Text style={[styles.label, { color: textColor }]}>Task Title</Text>

//           <TextInput
//             style={[
//               styles.input,
//               { backgroundColor: inputBg, borderColor: borderClr, color: textColor },
//             ]}
//             value={title}
//             onChangeText={setTitle}
//             placeholder="Task title"
//             placeholderTextColor={subTextColor}
//             editable={!loading}
//           />
//         </View>

//         {/* --------------------------------------------- DESCRIPTION */}
//         <View style={[styles.card, { backgroundColor: cardBg, borderColor: borderClr }]}>
//           <Text style={[styles.label, { color: textColor }]}>Description</Text>

//           <TextInput
//             style={[
//               styles.descriptionInput,
//               { backgroundColor: inputBg, borderColor: borderClr, color: textColor },
//             ]}
//             value={description}
//             onChangeText={setDescription}
//             placeholder="What needs to be done at this place?"
//             placeholderTextColor={subTextColor}
//             multiline
//             numberOfLines={4}
//             textAlignVertical="top"
//             editable={!loading}
//           />
//         </View>

//         {/* --------------------------------------------- THE PLACE */}
//         <LocationCard value={geofence} onChange={setGeofence} />

//         {/* ---------------------------------------------- SAVE BTNS */}
//         <View style={styles.btnRow}>
//           <TouchableOpacity
//             style={[styles.btn, styles.cancelBtn, { borderColor: borderClr }]}
//             onPress={() => navigation.goBack()}
//             disabled={loading}
//             activeOpacity={0.8}
//           >
//             <Text style={[styles.btnText, { color: subTextColor }]}>CANCEL</Text>
//           </TouchableOpacity>

//           <TouchableOpacity
//             style={[
//               styles.btn,
//               styles.submitBtn,
//               { backgroundColor: primaryColor },
//               !canSubmit && styles.btnDisabled,
//             ]}
//             onPress={saveTask}
//             disabled={!canSubmit}
//             activeOpacity={0.8}
//           >
//             {loading ? (
//               <ActivityIndicator color="#FFFFFF" size="small" />
//             ) : (
//               <Text style={styles.submitBtnText}>SAVE CHANGES</Text>
//             )}
//           </TouchableOpacity>
//         </View>
//       </ScrollView>
//     </SafeAreaView>
//   );
// };

// const styles = StyleSheet.create({
//   container: {
//     flex: 1,
//   },

//   header: {
//     flexDirection: 'row',
//     alignItems: 'center',
//     justifyContent: 'space-between',
//     paddingHorizontal: 16,
//     paddingVertical: 12,
//     borderBottomWidth: 1,
//   },

//   backBtn: {
//     padding: 4,
//   },

//   headerBox: {
//     paddingHorizontal: 16,
//     paddingVertical: 7,
//     borderRadius: 20,
//   },

//   headerText: {
//     fontSize: 15,
//     fontWeight: '700',
//   },

//   headerSpacer: {
//     width: 32,
//   },

//   content: {
//     padding: 16,
//     paddingBottom: 40,
//   },

//   card: {
//     borderRadius: 16,
//     borderWidth: 1,
//     padding: 16,
//     marginBottom: 14,
//   },

//   label: {
//     fontSize: 14,
//     fontWeight: '700',
//     marginBottom: 10,
//   },

//   input: {
//     borderWidth: 1,
//     borderRadius: 12,
//     paddingHorizontal: 14,
//     paddingVertical: 12,
//     fontSize: 14,
//   },

//   descriptionInput: {
//     borderWidth: 1,
//     borderRadius: 12,
//     paddingHorizontal: 14,
//     paddingVertical: 12,
//     fontSize: 14,
//     minHeight: 96,
//   },

//   radioContainer: {
//     marginTop: 2,
//   },

//   radioItem: {
//     flexDirection: 'row',
//     alignItems: 'center',
//     borderWidth: 1,
//     borderRadius: 14,
//     paddingHorizontal: 14,
//     paddingVertical: 13,
//     marginBottom: 10,
//   },

//   radioOuter: {
//     width: 20,
//     height: 20,
//     borderRadius: 10,
//     borderWidth: 2,
//     alignItems: 'center',
//     justifyContent: 'center',
//     marginRight: 12,
//   },

//   radioInner: {
//     width: 10,
//     height: 10,
//     borderRadius: 5,
//   },

//   radioTextWrapper: {
//     flex: 1,
//   },

//   radioLabelText: {
//     fontSize: 14,
//     fontWeight: '700',
//   },

//   radioSubLabelText: {
//     fontSize: 11.5,
//     marginTop: 3,
//   },

//   btnRow: {
//     flexDirection: 'row',
//     marginTop: 6,
//   },

//   btn: {
//     flex: 1,
//     borderRadius: 14,
//     alignItems: 'center',
//     justifyContent: 'center',
//     paddingVertical: 15,
//   },

//   cancelBtn: {
//     borderWidth: 1,
//     marginRight: 10,
//     backgroundColor: 'transparent',
//   },

//   submitBtn: {
//     borderWidth: 0,
//   },

//   btnDisabled: {
//     opacity: 0.5,
//   },

//   btnText: {
//     fontSize: 14,
//     fontWeight: '700',
//   },

//   submitBtnText: {
//     color: '#FFFFFF',
//     fontSize: 14,
//     fontWeight: '800',
//     letterSpacing: 0.5,
//   },
// });

// export default EditTaskLocationBased;
