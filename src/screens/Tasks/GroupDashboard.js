import { formatPktDateTime } from '../../utils/appTime';
import React, {
  useCallback,
  useEffect,
  useState,
} from "react";

import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  Alert,
  ActivityIndicator,
  StatusBar,
  Dimensions,
  RefreshControl,
} from "react-native";
import { SafeAreaView } from 'react-native-safe-area-context';

import Icon from "@react-native-vector-icons/ionicons";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { useTheme } from "../../context/ThemeContext";
import { BASE_URL } from "../../config/api";
import { BlockedTaskBadge } from "../../components/TaskDependenciesCard";
import AssignmentOfferCard from "../../components/AssignmentOfferCard";
import { taskPriorityMeta } from "../../utils/taskPriority";
import {
  incompletePrerequisites,
  isTaskBlocked,
} from "../../services/taskDependencies";
import { isDoneStatus, isExpiredTask } from "../../utils/taskStatus";

const { width } = Dimensions.get("window");

// Blocked view: says which prerequisite tasks the card is waiting for.
const blockedBecauseText = (task) => {
  const waiting = incompletePrerequisites(task);
  const names = (items) => {
    const titles = items.map((item) => `"${item.title}"`);
    return titles.length > 1
      ? `${titles.slice(0, -1).join(", ")} and ${titles[titles.length - 1]}`
      : titles[0];
  };

  // A prerequisite can be Done while one of its own prerequisites is not.
  // The backend still treats it as incomplete.
  const open = waiting.filter((item) => !item.isCompleted);
  const done = waiting.filter((item) => item.isCompleted);
  const parts = [];

  if (open.length) {
    parts.push(`Complete ${names(open)} first.`);
  }
  if (done.length) {
    parts.push(
      `${names(done)} ${done.length > 1 ? "have" : "has"} unfinished prerequisites.`
    );
  }

  const reason = parts.join(" ") || task.blockedReason;
  return reason ? `Blocked Because: ${reason}` : undefined;
};

const goToLogin = (navigation) => {
  navigation.reset({
    index: 0,
    routes: [
      {
        name: "AuthStack",
        state: {
          routes: [{ name: "Login" }],
        },
      },
    ],
  });
};

const GroupDashboard = ({ navigation, route }) => {
  const { theme, isDark: isDarkTheme } = useTheme();

  const groupId =
    route?.params?.groupId ??
    route?.params?.id ??
    route?.params?.group?.id ??
    null;

  const routeGroupName =
    route?.params?.groupName ||
    route?.params?.name ||
    route?.params?.group?.name ||
    "GROUP";

  const [groupName, setGroupName] = useState(
    String(routeGroupName).toUpperCase()
  );

  const [tasks, setTasks] = useState([]);
  const [members, setMembers] = useState([]);
  const [activity, setActivity] = useState([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isCreator, setIsCreator] = useState(null);
  // Signed-in member's id (AsyncStorage "userId"). Drives which task cards
  // show the edit icon — the API lets ONLY a task's creator save changes
  // (ManagmentController.UpdateTask filters on CreatedBy == currentUserId),
  // so showing it to anyone else would just end in "access denied".
  const [currentUserId, setCurrentUserId] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [taskView, setTaskView] = useState("pending"); // "pending" | "completed"
  const MAX_GROUP_MEMBERS = 10;

  const getToken = useCallback(async () => {
    try {
      const token = await AsyncStorage.getItem("token");

      if (!token) {
        Alert.alert(
          "Session Expired",
          "Please login again.",
          [
            {
              text: "OK",
              onPress: () => goToLogin(navigation),
            },
          ]
        );

        return null;
      }

      return token;
    } catch (error) {
      console.log("Get Token Error:", error);
      return null;
    }
  }, [navigation]);

  const apiFetch = useCallback(async (endpoint, options = {}) => {
    const token = await getToken();

    if (!token) {
      throw new Error("Authentication required");
    }

    const response = await fetch(
      `${BASE_URL}${endpoint}`,
      {
        ...options,
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          ...(options.headers || {}),
        },
      }
    );

    let data = null;

    try {
      const text = await response.text();

      if (text) {
        data = JSON.parse(text);
      }
    } catch (error) {
      console.log(
        "Response JSON Parse Error:",
        error
      );
    }

    console.log(
      `API ${options.method || "GET"} ${endpoint}:`,
      response.status,
      data
    );

    if (response.status === 401) {
      await AsyncStorage.removeItem("token");

      Alert.alert(
        "Session Expired",
        "Please login again.",
        [
          {
            text: "OK",
            onPress: () => goToLogin(navigation),
          },
        ]
      );

      throw new Error("Session expired");
    }

    if (response.status === 403) {
      throw new Error(
        data?.message ||
          "You are not allowed to access this group."
      );
    }

    if (!response.ok) {
      throw new Error(
        data?.message ||
          data?.error ||
          `Request failed with status ${response.status}`
      );
    }

    return data;
  }, [getToken, navigation]);

  const normalizeMember = (member, index) => {
    const userId =
      member?.userId ??
      member?.UserId ??
      member?.id ??
      member?.Id ??
      null;

    const name =
      member?.name ||
      member?.displayName ||
      member?.fullName ||
      member?.Name ||
      "Unknown Member";

    const phone =
      member?.phone ||
      member?.phoneNumber ||
      member?.Phone ||
      member?.PhoneNumber ||
      "";

    return {
      ...member,

      id: member?.id ?? member?.Id ?? index,

      userId,

      name:
        String(name).trim() ||
        "Unknown Member",

      phone:
        String(phone).trim(),

      role:
        member?.role ||
        member?.Role ||
        "Member",

      isRegistered:
        member?.isRegistered ??
        member?.IsRegistered ??
        userId !== null,

      uniqueKey:
        `${userId || "external"}-${index}`,
    };
  };

  const normalizeTask = useCallback((task, index) => {
    const rawStatus =
      task?.status ??
      task?.Status ??
      "Pending";

    const status =
      String(rawStatus).trim() || "Pending";

    return {
      ...task,

      id:
        task?.id ??
        task?.Id ??
        task?.taskId ??
        task?.TaskId ??
        index,

      title:
        task?.title ||
        task?.Title ||
        "Untitled Task",

      description:
        task?.description ||
        task?.Description ||
        "",

      status,

      dueDate:
        task?.dueDate ??
        task?.DueDate ??
        null,

      dueTime:
        task?.dueTime ??
        task?.DueTime ??
        null,

      isTimeBased:
        task?.isTimeBased ??
        task?.IsTimeBased ??
        false,

      groupId:
        task?.groupId ??
        task?.GroupId ??
        groupId,

      createdBy:
        task?.createdBy ??
        task?.CreatedBy ??
        null,

      createdByName:
        task?.createdByName ||
        task?.CreatedByName ||
        "",

      assignedTo:
        task?.assignedTo ??
        task?.AssignedTo ??
        null,

      assignedToName:
        task?.assignedToName ||
        task?.AssignedToName ||
        "",

      mentions:
        Array.isArray(task?.mentions)
          ? task.mentions
          : Array.isArray(task?.Mentions)
          ? task.Mentions
          : [],

      latitude:
        task?.latitude ??
        task?.Latitude ??
        null,

      longitude:
        task?.longitude ??
        task?.Longitude ??
        null,

      geofenceEnabled:
        task?.geofenceEnabled ??
        task?.GeofenceEnabled ??
        false,

      geofenceRadiusMeters:
        task?.geofenceRadiusMeters ??
        task?.GeofenceRadiusMeters ??
        200,

      isGroupArrival:
        task?.isGroupArrival ??
        task?.IsGroupArrival ??
        false,

      // Task 4 — calculated blocked state (additive; the stored
      // status above is never replaced by "Blocked").
      isBlocked:
        task?.isBlocked ??
        task?.IsBlocked ??
        false,

      blockedReason:
        task?.blockedReason ??
        task?.BlockedReason ??
        null,

      incompleteDependencies:
        Array.isArray(task?.incompleteDependencies)
          ? task.incompleteDependencies
          : Array.isArray(task?.IncompleteDependencies)
          ? task.IncompleteDependencies
          : [],

      // Recurring group task (carried by /Task/group/{id}/dashboard).
      isRecurring:
        task?.isRecurring ??
        task?.IsRecurring ??
        false,

      recurrenceType:
        task?.recurrenceType ??
        task?.RecurrenceType ??
        null,

      destinationName:
        task?.destinationName ||
        task?.DestinationName ||
        "",

      destinationAddress:
        task?.destinationAddress ||
        task?.DestinationAddress ||
        "",

      groupArrivalStatus:
        task?.groupArrivalStatus ??
        task?.GroupArrivalStatus ??
        null,

    };
  }, [groupId]);

  const fetchGroupData = useCallback(
    async (showLoader = true) => {
      if (
        groupId === null ||
        groupId === undefined ||
        String(groupId).trim() === ""
      ) {
        setLoading(false);

        Alert.alert(
          "Group Error",
          "Group ID was not provided."
        );

        return;
      }

      try {
        if (showLoader) {
          setLoading(true);
        }

        const response = await apiFetch(
          `/Task/group/${encodeURIComponent(
            groupId
          )}/dashboard`
        );

        console.log(
          "GROUP DASHBOARD API RESPONSE:",
          response
        );

        const responseGroupId =
          response?.groupId ??
          response?.GroupId ??
          groupId;

        const responseGroupName =
          response?.groupName ||
          response?.GroupName ||
          routeGroupName;

        const responseMembers =
          Array.isArray(response?.members)
            ? response.members
            : Array.isArray(response?.Members)
            ? response.Members
            : [];

        const responseTasks =
          Array.isArray(response?.tasks)
            ? response.tasks
            : Array.isArray(response?.Tasks)
            ? response.Tasks
            : [];

        console.log(
          "GROUP ID:",
          responseGroupId
        );

        console.log(
          "GROUP NAME:",
          responseGroupName
        );

        console.log(
          "GROUP MEMBERS:",
          responseMembers
        );

        console.log(
          "GROUP TASKS:",
          responseTasks
        );

        setGroupName(
          String(
            responseGroupName
          ).toUpperCase()
        );

        let resolvedCreator = null;
        const directFlag = response?.isCreator ?? response?.IsCreator;
        const storedUserId = await AsyncStorage.getItem("userId");

        // Remember who is signed in so the edit icon appears only on tasks
        // this member created (UpdateTask is creator-only server-side).
        setCurrentUserId(storedUserId ? Number(storedUserId) : null);

        if (typeof directFlag === "boolean") {
          resolvedCreator = directFlag;
        } else if (storedUserId) {
          let creatorId = response?.createdBy ?? response?.CreatedBy ?? null;

          if (creatorId === null) {
            try {
              const groupsResponse = await apiFetch("/Task/groups");
              const list = Array.isArray(groupsResponse?.data)
                ? groupsResponse.data
                : [];
              const match = list.find(
                (item) => String(item?.id ?? item?.Id) === String(groupId)
              );
              creatorId = match?.createdBy ?? match?.CreatedBy ?? null;
            } catch (error) {
              console.log("Creator lookup failed:", error);
            }
          }

          if (creatorId !== null) {
            resolvedCreator = Number(creatorId) === Number(storedUserId);
          }
        }

        setIsCreator(resolvedCreator);

        setMembers(
          responseMembers.map(
            normalizeMember
          )
        );

        setTasks(
          responseTasks.map(
            normalizeTask
          )
        );

        const responseActivity = Array.isArray(
          response?.recentActivity
        )
          ? response.recentActivity
          : Array.isArray(response?.RecentActivity)
          ? response.RecentActivity
          : [];

        setActivity(
          responseActivity.map((item, index) => ({
            id: item?.id ?? `activity-${index}`,
            type: String(item?.type || ''),
            message:
              item?.message || 'Group activity',
            senderName:
              item?.senderName || 'Group Member',
            taskTitle: item?.taskTitle || '',
            time: item?.sentAt
              ? formatPktDateTime(item.sentAt)
              : 'Just now',
          })),
        );
      } catch (error) {
        console.log(
          "Fetch Group Dashboard Error:",
          error
        );

        if (
          error?.message !==
            "Authentication required" &&
          error?.message !==
            "Session expired"
        ) {
          Alert.alert(
            "Error",
            error?.message ||
              "Failed to load group dashboard."
          );
        }

        setTasks([]);
      } finally {
        setLoading(false);
      }
    },
    [
      apiFetch,
      groupId,
      normalizeTask,
      routeGroupName,
    ]
  );

  useEffect(() => {
    fetchGroupData(true);
  }, [fetchGroupData]);

  useEffect(() => {
    const unsubscribe =
      navigation.addListener(
        "focus",
        () => {
          fetchGroupData(false);
        }
      );

    return unsubscribe;
  }, [
    navigation,
    fetchGroupData,
  ]);

  const handleRefresh = async () => {
    try {
      setRefreshing(true);

      await fetchGroupData(false);
    } finally {
      setRefreshing(false);
    }
  };

  const handleAddTimeTask = () => {
    navigation.navigate(
      "AddTaskTimeBased",
      {
        groupId: Number(groupId),
        groupName,
      }
    );
  };

  const handleAddNonTimeTask = () => {
    navigation.navigate(
      "AddTaskNonTimeBased",
      {
        groupId: Number(groupId),
        groupName,
      }
    );
  };

  const handleMembers = () => {
    navigation.navigate(
      "GroupMembersScreen",
      {
        groupId: Number(groupId),
        groupName,
      }
    );
  };

  const handleTaskPress = (task) => {
    navigation.navigate(
      "TaskGroupOverviewScreen",
      {
        task,
        groupId: Number(groupId),
        groupName,
      }
    );
  };

  // ============================================================
  // EDIT GROUP TASK (pencil icon on each task card)
  //
  // Same routing as HomeDashboard.handleEdit: a non-time task with a
  // saved, enabled place opens the location editor; otherwise the
  // time / non-time editor is chosen from isTimeBased. Every editor
  // PUTs /Managment/{task.id}, which the API allows only for the
  // task's creator — so the icon renders only on that member's cards.
  // ============================================================
  const isLocationBasedGroupTask = (task) =>
    task?.latitude !== null &&
    task?.latitude !== undefined &&
    task?.longitude !== null &&
    task?.longitude !== undefined &&
    task?.geofenceEnabled !== false;

  const canEditTask = (task) =>
    task?.id !== null &&
    task?.id !== undefined &&
    currentUserId !== null &&
    Number(task?.createdBy) === Number(currentUserId);

  const handleEditTask = (task) => {
    if (isLocationBasedGroupTask(task)) {
      navigation.navigate(
        "EditTaskLocationBased",
        {
          task,
        }
      );

      return;
    }

    navigation.navigate(
      task.isTimeBased ? "EditTaskTimeBased" : "EditTaskNonTimeBased",
      {
        task,
      }
    );
  };

  const handleOpenHistory = () => {
    navigation.navigate("GroupHistoryScreen", {
      groupId: Number(groupId),
      groupName,
    });
  };

  // Group Attendance (location-based attendance sessions for this group).
  // Additive header entry only — existing dashboard layout is unchanged.
  const handleOpenAttendance = () => {
    navigation.navigate("GroupAttendance", {
      groupId: Number(groupId),
      groupName,
    });
  };

  const handleAddMember = () => {
    if (members.length >= MAX_GROUP_MEMBERS) {
      Alert.alert(
        "Group Full",
        `A group can have a maximum of ${MAX_GROUP_MEMBERS} members, including the creator.`
      );
      return;
    }

    navigation.navigate(
      "AddMember",
      {
        groupId: Number(groupId),
        groupName,
      }
    );
  };

  const confirmDeleteGroup = async () => {
    if (deleting) return;

    setDeleting(true);
    try {
      await apiFetch(
        `/Task/group/${encodeURIComponent(groupId)}`,
        { method: "DELETE" }
      );

      Alert.alert(
        "Group Deleted",
        `"${groupName}" and all its tasks have been deleted.`,
        [
          {
            text: "OK",
            onPress: () => navigation.goBack(),
          },
        ]
      );
    } catch (error) {
      if (
        error?.message !== "Authentication required" &&
        error?.message !== "Session expired"
      ) {
        Alert.alert(
          "Error",
          error?.message || "Failed to delete group."
        );
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteGroup = () => {
    if (!isCreator || deleting) return;

    Alert.alert(
      "Delete Group",
      `Delete "${groupName}"? All of its tasks and members will be removed. This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: confirmDeleteGroup,
        },
      ]
    );
  };

  const confirmLeaveGroup = async () => {
    if (leaving) return;

    setLeaving(true);
    try {
      await apiFetch(
        `/Task/group/${encodeURIComponent(groupId)}/leave`,
        { method: "POST" }
      );

      Alert.alert(
        "Left Group",
        `You left "${groupName}".`,
        [{ text: "OK", onPress: () => navigation.goBack() }]
      );
    } catch (error) {
      if (
        error?.message !== "Authentication required" &&
        error?.message !== "Session expired"
      ) {
        Alert.alert(
          "Error",
          error?.message || "Failed to exit group."
        );
      }
    } finally {
      setLeaving(false);
    }
  };

  const handleLeaveGroup = () => {
    if (isCreator !== false || leaving) return;

    Alert.alert(
      "Exit Group",
      `Exit "${groupName}"? Tasks you picked will go back to the group for others to pick.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Exit",
          style: "destructive",
          onPress: confirmLeaveGroup,
        },
      ]
    );
  };

  const primaryColor =
    theme.primary || "#2563EB";

  const cardBg =
    theme.card || "#FFFFFF";

  const textColor =
    theme.text || "#0F172A";

  const subTextColor =
    theme.subText || "#64748B";

  const borderColor =
    theme.border || "#E2E8F0";

  const inputBg =
    theme.inputBg ||
    (theme.bg === "#000000" ||
    theme.bg === "#0F172A"
      ? "#1E293B"
      : "#F8FAFC");

  const isDark =
    theme.bg === "#000000" ||
    theme.bg === "#0F172A";

  // Same rule as GroupHistoryScreen, so both always list the same Done tasks.
  const completedTasks =
    tasks.filter(
      (task) => isDoneStatus(task.status)
    );

  const pendingTasks =
    tasks.filter(
      (task) => !isDoneStatus(task.status) && !isExpiredTask(task)
    );

  // Task 4 — blocked tasks are a subset of the pending ones
  // (their stored status stays Pending; "Blocked" is calculated).
  const blockedTasks = tasks.filter(
    (task) => isTaskBlocked(task) && !isExpiredTask(task)
  );

  // Expired tasks stay visible here (same grouping as Group History)
  // instead of silently disappearing from every dashboard tab.
  const expiredTasks = tasks.filter((task) => isExpiredTask(task));

  const visibleTasks = {
    pending: pendingTasks,
    completed: completedTasks,
    blocked: blockedTasks,
    expired: expiredTasks,
  }[taskView];

  return (
    <SafeAreaView
      style={[
        styles.container,
        {
          backgroundColor:
            theme.bg,
        },
      ]}
    >
      <StatusBar
        barStyle={
          isDark
            ? "light-content"
            : "dark-content"
        }
        backgroundColor={theme.bg}
      />

      <View
        style={[
          styles.header,
          {
            backgroundColor:
              theme.bg,
            borderBottomColor:
              borderColor,
          },
        ]}
      >
        <TouchableOpacity
          style={styles.backButton}
          onPress={() =>
            navigation.goBack()
          }
          activeOpacity={0.7}
        >
          <Icon
            name="arrow-back"
            size={24}
            color={textColor}
          />
        </TouchableOpacity>

        <View
          style={styles.headerCenter}
        >
          <Text
            style={[
              styles.headerTitle,
              {
                color: textColor,
              },
            ]}
            numberOfLines={1}
          >
            {groupName}
          </Text>

          <Text
            style={[
              styles.headerSubtitle,
              {
                color: subTextColor,
              },
            ]}
          >
            Group Dashboard
          </Text>
        </View>

        <View style={styles.headerActions}>
          <TouchableOpacity
            style={styles.headerAddButton}
            onPress={handleOpenAttendance}
            activeOpacity={0.7}
            accessibilityLabel="Group attendance"
            testID="group-attendance-button"
          >
            <Icon name="calendar-outline" size={23} color={primaryColor} />
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.headerAddButton}
            onPress={handleOpenHistory}
            activeOpacity={0.7}
            accessibilityLabel="Group task history"
            testID="group-history-button"
          >
            <Icon name="time-outline" size={23} color={primaryColor} />
          </TouchableOpacity>

          {isCreator === true && (
            <TouchableOpacity
              style={styles.headerAddButton}
              onPress={handleDeleteGroup}
              disabled={deleting}
              activeOpacity={0.7}
              testID="group-delete-button"
            >
              {deleting ? (
                <ActivityIndicator size="small" color="#DC2626" />
              ) : (
                <Icon name="trash-outline" size={22} color="#DC2626" />
              )}
            </TouchableOpacity>
          )}

          {isCreator === false && (
            <TouchableOpacity
              style={styles.headerAddButton}
              onPress={handleLeaveGroup}
              disabled={leaving}
              activeOpacity={0.7}
              testID="group-leave-button"
            >
              {leaving ? (
                <ActivityIndicator size="small" color="#DC2626" />
              ) : (
                <Icon name="exit-outline" size={22} color="#DC2626" />
              )}
            </TouchableOpacity>
          )}

          {isCreator !== null && (
            <TouchableOpacity
              style={styles.headerAddButton}
              onPress={handleAddMember}
              activeOpacity={0.7}
            >
              <Icon
                name="person-add-outline"
                size={23}
                color={primaryColor}
              />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={
          false
        }
        contentContainerStyle={
          styles.content
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={
              handleRefresh
            }
          />
        }
      >
        {/* Feature 8: private nearest-member assignment offer for THIS
            member — renders nothing when no offer is pending. */}
        <AssignmentOfferCard onResponded={fetchGroupData} />
        <View
          style={
            styles.responsiveWrapper
          }
        >
          <View
            style={[
              styles.groupCard,
              {
                backgroundColor:
                  cardBg,
                borderColor:
                  borderColor,
              },
            ]}
          >
            <View
              style={[
                styles.groupIcon,
                {
                  backgroundColor:
                    primaryColor,
                },
              ]}
            >
              <Icon
                name="people"
                size={30}
                color="#FFFFFF"
              />
            </View>

            <View
              style={styles.groupInfo}
            >
              <Text
                style={[
                  styles.groupTitle,
                  {
                    color:
                      textColor,
                  },
                ]}
                numberOfLines={1}
              >
                {groupName}
              </Text>

              <Text
                style={[
                  styles.groupSubtitle,
                  {
                    color:
                      subTextColor,
                  },
                ]}
              >
                Group task management
              </Text>
            </View>
          </View>

          <TouchableOpacity
            style={[
              styles.membersCard,
              {
                backgroundColor:
                  cardBg,
                borderColor:
                  borderColor,
              },
            ]}
            onPress={
              handleMembers
            }
            activeOpacity={0.75}
          >
            <View
              style={[
                styles.membersIcon,
                {
                  backgroundColor:
                    inputBg,
                },
              ]}
            >
              <Icon
                name="people-outline"
                size={25}
                color={primaryColor}
              />
            </View>

            <View
              style={styles.membersInfo}
            >
              <Text
                style={[
                  styles.membersTitle,
                  {
                    color:
                      textColor,
                  },
                ]}
              >
                Total Group Members
              </Text>

              <Text
                style={[
                  styles.membersCount,
                  {
                    color:
                      primaryColor,
                  },
                ]}
              >
                {members.length}
              </Text>
            </View>

            <Icon
              name="chevron-forward"
              size={22}
              color={subTextColor}
            />
          </TouchableOpacity>

          {/* ==================================================
              RECENT ACTIVITY (pick / ignore / mention / create
              / done / forward events)
          ================================================== */}

          {activity.length > 0 && (
            <View style={styles.activityContainer}>
              <View
                style={styles.sectionHeader}
              >
                <Text
                  style={[
                    styles.sectionTitle,
                    {
                      color:
                        textColor,
                    },
                  ]}
                >
                  Recent Activity
                </Text>

                <Text
                  style={[
                    styles.taskCount,
                    {
                      color:
                        subTextColor,
                    },
                  ]}
                >
                  {activity.length} events
                </Text>
              </View>

              {activity.slice(0, 6).map(item => (
                <View
                  key={item.id}
                  style={[
                    styles.activityRow,
                    {
                      backgroundColor:
                        cardBg || '#FFFFFF',
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.activityIcon,
                      {
                        backgroundColor:
                          item.type === 'TaskVolunteerPicked'
                            ? '#EDE9FE'
                            : item.type === 'TaskPicked'
                            ? '#D1FAE5'
                            : item.type === 'TaskIgnored'
                            ? '#FEE2E2'
                            : item.type === 'Mention'
                            ? '#CFFAFE'
                            : item.type === 'TaskDone'
                            ? '#DCFCE7'
                            : item.type === 'TaskCreated'
                            ? '#DBEAFE'
                            : '#FEF3C7',
                      },
                    ]}
                  >
                    <Icon
                      name={
                        item.type === 'TaskVolunteerPicked'
                          ? 'swap-horizontal-outline'
                          : item.type === 'TaskPicked'
                          ? 'hand-left-outline'
                          : item.type === 'TaskIgnored'
                          ? 'close-circle-outline'
                          : item.type === 'Mention'
                          ? 'at-outline'
                          : item.type === 'TaskDone'
                          ? 'checkmark-done-outline'
                          : item.type === 'TaskCreated'
                          ? 'add-circle-outline'
                          : 'arrow-redo-outline'
                      }
                      size={16}
                      color={
                        item.type === 'TaskVolunteerPicked'
                          ? '#6D28D9'
                          : item.type === 'TaskPicked'
                          ? '#047857'
                          : item.type === 'TaskIgnored'
                          ? '#B91C1C'
                          : item.type === 'Mention'
                          ? '#0E7490'
                          : item.type === 'TaskDone'
                          ? '#166534'
                          : item.type === 'TaskCreated'
                          ? '#1D4ED8'
                          : '#B45309'
                      }
                    />
                  </View>

                  <View style={styles.activityText}>
                    <Text
                      numberOfLines={2}
                      style={[
                        styles.activityMessage,
                        {
                          color: textColor,
                        },
                      ]}
                    >
                      {item.message}
                    </Text>

                    <Text
                      numberOfLines={1}
                      style={[
                        styles.activityTime,
                        {
                          color: subTextColor,
                        },
                      ]}
                    >
                      {item.time}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          )}

          <View
            style={styles.sectionHeader}
          >
            <Text
              style={[
                styles.sectionTitle,
                {
                  color:
                    textColor,
                },
              ]}
            >
              Group Tasks
            </Text>

            <Text
              style={[
                styles.taskCount,
                {
                  color:
                    subTextColor,
                },
              ]}
            >
              {pendingTasks.length} active
            </Text>
          </View>

          <View
            style={styles.statsRow}
          >
            <View
              style={[
                styles.statCard,
                {
                  backgroundColor:
                    cardBg,
                  borderColor:
                    borderColor,
                },
              ]}
            >
              <Text
                style={[
                  styles.statNumber,
                  {
                    color:
                      primaryColor,
                  },
                ]}
              >
                {pendingTasks.length}
              </Text>

              <Text
                style={[
                  styles.statLabel,
                  {
                    color:
                      subTextColor,
                  },
                ]}
              >
                Pending
              </Text>
            </View>

            <View
              style={[
                styles.statCard,
                {
                  backgroundColor:
                    cardBg,
                  borderColor:
                    borderColor,
                },
              ]}
            >
              <Text
                style={[
                  styles.statNumber,
                  {
                    color:
                      "#16A34A",
                  },
                ]}
              >
                {completedTasks.length}
              </Text>

              <Text
                style={[
                  styles.statLabel,
                  {
                    color:
                      subTextColor,
                  },
                ]}
              >
                Completed
              </Text>
            </View>

            <View
              style={[
                styles.statCard,
                {
                  backgroundColor:
                    cardBg,
                  borderColor:
                    borderColor,
                },
              ]}
            >
              <Text
                style={[
                  styles.statNumber,
                  {
                    color:
                      "#D97706",
                  },
                ]}
              >
                {blockedTasks.length}
              </Text>

              <Text
                style={[
                  styles.statLabel,
                  {
                    color:
                      subTextColor,
                  },
                ]}
              >
                Blocked
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.viewToggleRow,
              { backgroundColor: cardBg, borderColor: borderColor },
            ]}
          >
            {[
              { key: "pending", label: "Pending", count: pendingTasks.length },
              { key: "completed", label: "Completed", count: completedTasks.length },
              { key: "blocked", label: "Blocked", count: blockedTasks.length },
              { key: "expired", label: "Expired", count: expiredTasks.length },
            ].map((option) => {
              const active = taskView === option.key;
              return (
                <TouchableOpacity
                  key={option.key}
                  style={[
                    styles.viewToggleButton,
                    active && { backgroundColor: primaryColor },
                  ]}
                  onPress={() => setTaskView(option.key)}
                  activeOpacity={0.7}
                  testID={`task-view-${option.key}`}
                >
                  <Text
                    style={[
                      styles.viewToggleText,
                      { color: active ? "#FFFFFF" : subTextColor },
                    ]}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {option.label} ({option.count})
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {loading ? (
            <View
              style={
                styles.loadingContainer
              }
            >
              <ActivityIndicator
                size="large"
                color={
                  primaryColor
                }
              />

              <Text
                style={[
                  styles.loadingText,
                  {
                    color:
                      subTextColor,
                  },
                ]}
              >
                Loading group...
              </Text>
            </View>
          ) : visibleTasks.length === 0 ? (
            <View
              style={[
                styles.emptyCard,
                {
                  backgroundColor:
                    cardBg,
                  borderColor:
                    borderColor,
                },
              ]}
            >
              <Icon
                name="clipboard-outline"
                size={50}
                color={
                  subTextColor
                }
              />

              <Text
                style={[
                  styles.emptyTitle,
                  {
                    color:
                      textColor,
                  },
                ]}
              >
                {taskView === "expired"
                  ? "No Expired Tasks"
                  : taskView === "blocked"
                  ? "No Blocked Tasks"
                  : taskView === "completed"
                  ? "No Completed Tasks"
                  : completedTasks.length > 0
                  ? "All Tasks Done"
                  : "No Group Tasks"}
              </Text>

              <Text
                style={[
                  styles.emptyText,
                  {
                    color:
                      subTextColor,
                  },
                ]}
              >
                {taskView === "expired"
                  ? "Tasks past their due date and time show up here."
                  : taskView === "blocked"
                  ? "Tasks waiting for a prerequisite show up here."
                  : "Add a task to this group to get started."}
              </Text>
            </View>
          ) : (
            <View>
              {visibleTasks.map(
                (task, index) => {
                  const isCompleted =
                    String(
                      task.status
                    ).toLowerCase() ===
                      "done" ||
                    String(
                      task.status
                    ).toLowerCase() ===
                      "completed";

                  return (
                    <TouchableOpacity
                      key={String(
                        task.id ??
                          index
                      )}
                      style={[
                        styles.taskCard,
                        {
                          backgroundColor:
                            cardBg,
                          borderColor:
                            borderColor,
                        },
                      ]}
                      onPress={() =>
                        handleTaskPress(
                          task
                        )
                      }
                      activeOpacity={
                        0.75
                      }
                    >
                      <View
                        style={[
                          styles.taskIcon,
                          {
                            backgroundColor:
                              task.isTimeBased
                                ? primaryColor
                                : "#7C3AED",
                          },
                        ]}
                      >
                        <Icon
                          name={
                            task.isTimeBased
                              ? "time-outline"
                              : "clipboard-outline"
                          }
                          size={22}
                          color="#FFFFFF"
                        />
                      </View>

                      <View
                        style={
                          styles.taskInfo
                        }
                      >
                        <Text
                          style={[
                            styles.taskTitle,
                            {
                              color:
                                textColor,
                            },
                          ]}
                          numberOfLines={
                            2
                          }
                        >
                          {task.title}
                        </Text>

                        {/* Task priority badge (personal & group tasks).
                            High = red, Medium = orange, Low = green. The API
                            already returns High tasks first, so the badge and
                            the order always agree. */}
                        {task.priority ? (
                          <View
                            style={{
                              alignSelf: "flex-start",
                              marginTop: 4,
                              paddingHorizontal: 8,
                              paddingVertical: 2,
                              borderRadius: 6,
                              backgroundColor: taskPriorityMeta(
                                task.priority
                              ).color,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 9,
                                fontWeight: "800",
                                color: "#FFFFFF",
                                letterSpacing: 0.4,
                              }}
                            >
                              {taskPriorityMeta(
                                task.priority
                              ).label.toUpperCase()}
                            </Text>
                          </View>
                        ) : null}

                        {task.description ? (
                          <Text
                            style={[
                              styles.taskDescription,
                              {
                                color:
                                  subTextColor,
                              },
                            ]}
                            numberOfLines={
                              2
                            }
                          >
                            {
                              task.description
                            }
                          </Text>
                        ) : null}

                        <View
                          style={
                            styles.taskMeta
                          }
                        >
                          {task.dueDate ? (
                            <View
                              style={
                                styles.metaItem
                              }
                            >
                              <Icon
                                name="calendar-outline"
                                size={14}
                                color={
                                  subTextColor
                                }
                              />

                              <Text
                                style={[
                                  styles.metaText,
                                  {
                                    color:
                                      subTextColor,
                                  },
                                ]}
                              >
                                {
                                  task.dueDate
                                }
                              </Text>
                            </View>
                          ) : null}

                          {task.dueTime ? (
                            <View
                              style={
                                styles.metaItem
                              }
                            >
                              <Icon
                                name="time-outline"
                                size={14}
                                color={
                                  subTextColor
                                }
                              />

                              <Text
                                style={[
                                  styles.metaText,
                                  {
                                    color:
                                      subTextColor,
                                  },
                                ]}
                              >
                                {
                                  task.dueTime
                                }
                              </Text>
                            </View>
                          ) : null}
                        </View>

                        {task.createdByName ? (
                          <Text
                            style={[
                              styles.createdByText,
                              {
                                color:
                                  subTextColor,
                              },
                            ]}
                            numberOfLines={
                              1
                            }
                          >
                            Created by:{" "}
                            {
                              task.createdByName
                            }
                          </Text>
                        ) : null}

                        {/* Task 4 — calculated blocked state */}
                        <BlockedTaskBadge
                          task={task}
                          message={
                            taskView === "blocked"
                              ? blockedBecauseText(task)
                              : undefined
                          }
                          messageStyle={
                            taskView === "blocked" && isDarkTheme
                              ? styles.blockedReasonDark
                              : undefined
                          }
                        />

                        {task.assignedToName || taskView === "blocked" ? (
                          <Text
                            style={[
                              styles.assignedText,
                              {
                                color:
                                  primaryColor,
                              },
                            ]}
                            numberOfLines={
                              1
                            }
                          >
                            Assigned to:{" "}
                            {
                              task.assignedToName || "Not picked yet"
                            }
                          </Text>
                        ) : null}

                        {task.mentions?.length >
                        0 ? (
                          <Text
                            style={[
                              styles.mentionText,
                              {
                                color:
                                  "#7C3AED",
                              },
                            ]}
                            numberOfLines={
                              2
                            }
                          >
                            Mentioned:{" "}
                            {task.mentions
                              .map(
                                (
                                  mention
                                ) =>
                                  mention?.mentionedUserName ||
                                  mention?.MentionedUserName ||
                                  ""
                              )
                              .filter(
                                Boolean
                              )
                              .join(
                                ", "
                              )}
                          </Text>
                        ) : null}

                        {/* Recurring group task (additive chip, reuses the
                            existing arrival-chip styling). */}
                        {task.isRecurring ? (
                          <View
                            style={[
                              styles.arrivalChip,
                              { borderColor: "#7C3AED" },
                            ]}
                          >
                            <Icon
                              name="repeat"
                              size={13}
                              color="#7C3AED"
                            />

                            <Text
                              style={[
                                styles.arrivalChipText,
                                { color: "#7C3AED" },
                              ]}
                            >
                              {`REPEATS ${String(
                                task.recurrenceType || ""
                              ).toUpperCase()}`.trim()}
                            </Text>
                          </View>
                        ) : null}

                        {task.isGroupArrival ? (
                          <TouchableOpacity
                            onPress={(event) => {
                              event?.stopPropagation?.();
                              navigation.navigate("GroupArrivalScreen", {
                                taskId: Number(task.id),
                                title: task.title,
                              });
                            }}
                            activeOpacity={0.75}
                            style={[styles.arrivalChip, { borderColor: "#099D9F" }]}
                          >
                            <Icon
                              name="people-outline"
                              size={13}
                              color="#099D9F"
                            />

                            <Text
                              style={[
                                styles.arrivalChipText,
                                { color: "#099D9F" },
                              ]}
                            >
                              {task.groupArrivalStatus === "AllArrived"
                                ? "EVERYONE ARRIVED"
                                : "VIEW ARRIVALS"}
                            </Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>

                      <View style={styles.taskSide}>
                        {canEditTask(task) ? (
                          <TouchableOpacity
                            style={[
                              styles.taskEditButton,
                              {
                                backgroundColor: inputBg,
                                borderColor,
                              },
                            ]}
                            onPress={(event) => {
                              event?.stopPropagation?.();
                              handleEditTask(task);
                            }}
                            activeOpacity={0.7}
                            hitSlop={{
                              top: 8,
                              bottom: 8,
                              left: 8,
                              right: 8,
                            }}
                            accessibilityLabel={`Edit ${task.title}`}
                            accessibilityRole="button"
                            testID={`group-task-edit-${task.id}`}
                          >
                            <Icon
                              name="create-outline"
                              size={16}
                              color={primaryColor}
                            />
                          </TouchableOpacity>
                        ) : null}

                        <View
                          style={[
                            styles.statusBadge,
                            {
                              backgroundColor:
                                isCompleted
                                  ? "#DCFCE7"
                                  : inputBg,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusText,
                              {
                                color:
                                  isCompleted
                                    ? "#16A34A"
                                    : primaryColor,
                              },
                            ]}
                          >
                            {
                              task.status
                            }
                          </Text>
                        </View>
                      </View>
                    </TouchableOpacity>
                  );
                }
              )}
            </View>
          )}

          <View
            style={
              styles.actionSection
            }
          >
            <Text
              style={[
                styles.actionTitle,
                {
                  color:
                    textColor,
                },
              ]}
            >
              Add Group Task
            </Text>

            <View
              style={styles.actionRow}
            >
              <TouchableOpacity
                style={[
                  styles.actionButton,
                  {
                    backgroundColor:
                      primaryColor,
                  },
                ]}
                onPress={
                  handleAddTimeTask
                }
                activeOpacity={0.8}
              >
                <Icon
                  name="time-outline"
                  size={22}
                  color="#FFFFFF"
                />

                <Text
                  style={
                    styles.actionButtonText
                  }
                >
                  Time Based
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.actionButton,
                  {
                    backgroundColor:
                      "#7C3AED",
                  },
                ]}
                onPress={
                  handleAddNonTimeTask
                }
                activeOpacity={0.8}
              >
                <Icon
                  name="clipboard-outline"
                  size={22}
                  color="#FFFFFF"
                />

                <Text
                  style={
                    styles.actionButtonText
                  }
                >
                  Non-Time
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </ScrollView>

      <View
        style={[
          styles.bottom,
          {
            backgroundColor:
              theme.bottomNav ||
              (isDark
                ? "#1E293B"
                : "#0F172A"),
            borderTopColor:
              borderColor,
          },
        ]}
      >
        <TouchableOpacity
          style={styles.iconBtn}
          onPress={() =>
            navigation.navigate(
              "HomeDashboard"
            )
          }
          activeOpacity={0.7}
        >
          <Icon
            name="home"
            size={22}
            color="#FFFFFF"
          />

          <Text
            style={
              styles.bottomNavText
            }
          >
            Home
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.iconBtn}
          onPress={
            handleMembers
          }
          activeOpacity={0.7}
        >
          <Icon
            name="people"
            size={22}
            color="#FFFFFF"
          />

          <Text
            style={
              styles.bottomNavText
            }
          >
            Members
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.iconBtn}
          onPress={() =>
            navigation.navigate(
              "TimeBasedHistoryScreen"
            )
          }
          activeOpacity={0.7}
        >
          <Icon
            name="time"
            size={22}
            color="#FFFFFF"
          />

          <Text
            style={
              styles.bottomNavText
            }
          >
            History
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.iconBtn}
          onPress={() =>
            navigation.navigate(
              "SettingScreen"
            )
          }
          activeOpacity={0.7}
        >
          <Icon
            name="settings"
            size={22}
            color="#FFFFFF"
          />

          <Text
            style={
              styles.bottomNavText
            }
          >
            Settings
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

export default GroupDashboard;

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },

  header: {
    height: 70,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    borderBottomWidth: 1,
  },

  backButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
  },

  headerCenter: {
    flex: 1,
    alignItems: "center",
    paddingHorizontal: 10,
  },

  headerTitle: {
    fontSize: 17,
    fontWeight: "800",
    textTransform: "uppercase",
  },

  headerSubtitle: {
    fontSize: 11,
    marginTop: 2,
  },

  headerAddButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },

  headerActions: {
    flexDirection: "row",
    alignItems: "center",
  },

  content: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 100,
  },

  responsiveWrapper: {
    width: "100%",
    maxWidth: 650,
    alignSelf: "center",
  },

  groupCard: {
    minHeight: 90,
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 14,
    elevation: 2,
    shadowColor: "#000",
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.05,
    shadowRadius: 4,
  },

  groupIcon: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 13,
  },

  groupInfo: {
    flex: 1,
  },

  groupTitle: {
    fontSize: 20,
    fontWeight: "800",
  },

  groupSubtitle: {
    fontSize: 12,
    marginTop: 4,
  },

  membersCard: {
    minHeight: 78,
    borderRadius: 15,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 20,
  },

  membersIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },

  membersInfo: {
    flex: 1,
  },

  membersTitle: {
    fontSize: 13,
    fontWeight: "700",
  },

  membersCount: {
    fontSize: 22,
    fontWeight: "800",
    marginTop: 2,
  },

  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },

  activityContainer: {
    marginBottom: 18,
  },

  activityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    padding: 10,
    marginTop: 8,
    gap: 10,
  },

  activityIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },

  activityText: {
    flex: 1,
  },

  activityMessage: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.15,
  },

  activityTime: {
    fontSize: 10,
    marginTop: 2,
    letterSpacing: 0.15,
  },

  sectionTitle: {
    fontSize: 18,
    fontWeight: "800",
  },

  taskCount: {
    fontSize: 12,
  },

  viewToggleRow: {
    flexDirection: "row",
    borderWidth: 1,
    borderRadius: 12,
    padding: 4,
    marginBottom: 14,
  },
  viewToggleButton: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 2,
    borderRadius: 9,
    alignItems: "center",
  },
  viewToggleText: {
    fontSize: width < 360 ? 12 : 14,
    fontWeight: "600",
  },
  blockedReasonDark: {
    color: "#FBBF24",
  },
  statsRow: {
    flexDirection:
      width < 360
        ? "column"
        : "row",
    gap: 10,
    marginBottom: 14,
  },

  statCard: {
    flex: 1,
    minHeight: 76,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    alignItems: "center",
    justifyContent: "center",
  },

  statNumber: {
    fontSize: 23,
    fontWeight: "800",
  },

  statLabel: {
    fontSize: 11,
    marginTop: 3,
  },

  loadingContainer: {
    minHeight: 220,
    alignItems: "center",
    justifyContent: "center",
  },

  loadingText: {
    marginTop: 10,
    fontSize: 13,
  },

  emptyCard: {
    minHeight: 220,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
    marginBottom: 20,
  },

  emptyTitle: {
    fontSize: 17,
    fontWeight: "800",
    marginTop: 12,
  },

  emptyText: {
    fontSize: 12,
    marginTop: 5,
    textAlign: "center",
  },

  taskCard: {
    minHeight: 105,
    borderRadius: 15,
    borderWidth: 1,
    padding: 12,
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 10,
    elevation: 1,
  },

  taskIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 11,
  },

  taskInfo: {
    flex: 1,
    paddingRight: 5,
  },

  // Right edge of a task card: pencil (only on the creator's own tasks)
  // sitting above the status badge.
  taskSide: {
    alignItems: "flex-end",
    gap: 6,
  },

  taskEditButton: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },

  taskTitle: {
    fontSize: 15,
    fontWeight: "750",
  },

  taskDescription: {
    fontSize: 11,
    lineHeight: 16,
    marginTop: 4,
  },

  taskMeta: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginTop: 7,
    gap: 10,
  },

  metaItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },

  metaText: {
    fontSize: 10,
  },

  createdByText: {
    fontSize: 10,
    fontWeight: "600",
    marginTop: 6,
  },

  assignedText: {
    fontSize: 10,
    fontWeight: "700",
    marginTop: 4,
  },

  mentionText: {
    fontSize: 10,
    fontWeight: "700",
    marginTop: 4,
  },

  statusBadge: {
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 5,
    alignSelf: "flex-start",
  },

  statusText: {
    fontSize: 9,
    fontWeight: "800",
    textTransform: "uppercase",
  },

  arrivalChip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    marginTop: 7,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
  },

  arrivalChipText: {
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.3,
  },

  actionSection: {
    marginTop: 10,
  },

  actionTitle: {
    fontSize: 16,
    fontWeight: "800",
    marginBottom: 10,
  },

  actionRow: {
    flexDirection:
      width < 360
        ? "column"
        : "row",
    gap: 10,
  },

  actionButton: {
    flex: 1,
    minHeight: 52,
    borderRadius: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
    gap: 8,
    elevation: 2,
  },

  actionButtonText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800",
  },

  bottom: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 65,
    flexDirection: "row",
    justifyContent: "space-around",
    alignItems: "center",
    borderTopWidth: 1,
    elevation: 10,
  },

  iconBtn: {
    flex: 1,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 5,
  },

  bottomNavText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "600",
    marginTop: 3,
  },
});























































































































// import React, {
//   useCallback,
//   useEffect,
//   useState,
// } from "react";

// import {
//   ScrollView,
//   StyleSheet,
//   Text,
//   TouchableOpacity,
//   View,
//   Alert,
//   ActivityIndicator,
//   StatusBar,
//   Dimensions,
//   RefreshControl,
// } from "react-native";
// import { SafeAreaView } from 'react-native-safe-area-context';

// import Icon from "@react-native-vector-icons/ionicons";
// import AsyncStorage from "@react-native-async-storage/async-storage";

// import { useTheme } from "../../context/ThemeContext";
// import { BASE_URL } from "../../config/api";
// import { BlockedTaskBadge } from "../../components/TaskDependenciesCard";
// import { isTaskBlocked } from "../../services/taskDependencies";

// const { width } = Dimensions.get("window");

// const goToLogin = (navigation) => {
//   navigation.reset({
//     index: 0,
//     routes: [
//       {
//         name: "AuthStack",
//         state: {
//           routes: [{ name: "Login" }],
//         },
//       },
//     ],
//   });
// };

// const GroupDashboard = ({ navigation, route }) => {
//   const { theme } = useTheme();

//   const groupId =
//     route?.params?.groupId ??
//     route?.params?.id ??
//     route?.params?.group?.id ??
//     null;

//   const routeGroupName =
//     route?.params?.groupName ||
//     route?.params?.name ||
//     route?.params?.group?.name ||
//     "GROUP";

//   const [groupName, setGroupName] = useState(
//     String(routeGroupName).toUpperCase()
//   );

//   const [tasks, setTasks] = useState([]);
//   const [members, setMembers] = useState([]);
//   const [activity, setActivity] = useState([]);

//   const [loading, setLoading] = useState(true);
//   const [refreshing, setRefreshing] = useState(false);
//   const [isCreator, setIsCreator] = useState(null);
//   const [deleting, setDeleting] = useState(false);
//   const [leaving, setLeaving] = useState(false);
//   const [taskView, setTaskView] = useState("pending"); // "pending" | "completed"
//   const MAX_GROUP_MEMBERS = 10;

//   const getToken = useCallback(async () => {
//     try {
//       const token = await AsyncStorage.getItem("token");

//       if (!token) {
//         Alert.alert(
//           "Session Expired",
//           "Please login again.",
//           [
//             {
//               text: "OK",
//               onPress: () => goToLogin(navigation),
//             },
//           ]
//         );

//         return null;
//       }

//       return token;
//     } catch (error) {
//       console.log("Get Token Error:", error);
//       return null;
//     }
//   }, [navigation]);

//   const apiFetch = useCallback(async (endpoint, options = {}) => {
//     const token = await getToken();

//     if (!token) {
//       throw new Error("Authentication required");
//     }

//     const response = await fetch(
//       `${BASE_URL}${endpoint}`,
//       {
//         ...options,
//         headers: {
//           Accept: "application/json",
//           "Content-Type": "application/json",
//           Authorization: `Bearer ${token}`,
//           ...(options.headers || {}),
//         },
//       }
//     );

//     let data = null;

//     try {
//       const text = await response.text();

//       if (text) {
//         data = JSON.parse(text);
//       }
//     } catch (error) {
//       console.log(
//         "Response JSON Parse Error:",
//         error
//       );
//     }

//     console.log(
//       `API ${options.method || "GET"} ${endpoint}:`,
//       response.status,
//       data
//     );

//     if (response.status === 401) {
//       await AsyncStorage.removeItem("token");

//       Alert.alert(
//         "Session Expired",
//         "Please login again.",
//         [
//           {
//             text: "OK",
//             onPress: () => goToLogin(navigation),
//           },
//         ]
//       );

//       throw new Error("Session expired");
//     }

//     if (response.status === 403) {
//       throw new Error(
//         data?.message ||
//           "You are not allowed to access this group."
//       );
//     }

//     if (!response.ok) {
//       throw new Error(
//         data?.message ||
//           data?.error ||
//           `Request failed with status ${response.status}`
//       );
//     }

//     return data;
//   }, [getToken, navigation]);

//   const normalizeMember = (member, index) => {
//     const userId =
//       member?.userId ??
//       member?.UserId ??
//       member?.id ??
//       member?.Id ??
//       null;

//     const name =
//       member?.name ||
//       member?.displayName ||
//       member?.fullName ||
//       member?.Name ||
//       "Unknown Member";

//     const phone =
//       member?.phone ||
//       member?.phoneNumber ||
//       member?.Phone ||
//       member?.PhoneNumber ||
//       "";

//     return {
//       ...member,

//       id: member?.id ?? member?.Id ?? index,

//       userId,

//       name:
//         String(name).trim() ||
//         "Unknown Member",

//       phone:
//         String(phone).trim(),

//       role:
//         member?.role ||
//         member?.Role ||
//         "Member",

//       isRegistered:
//         member?.isRegistered ??
//         member?.IsRegistered ??
//         userId !== null,

//       uniqueKey:
//         `${userId || "external"}-${index}`,
//     };
//   };

//   const normalizeTask = useCallback((task, index) => {
//     const rawStatus =
//       task?.status ??
//       task?.Status ??
//       "Pending";

//     const status =
//       String(rawStatus).trim() || "Pending";

//     return {
//       ...task,

//       id:
//         task?.id ??
//         task?.Id ??
//         task?.taskId ??
//         task?.TaskId ??
//         index,

//       title:
//         task?.title ||
//         task?.Title ||
//         "Untitled Task",

//       description:
//         task?.description ||
//         task?.Description ||
//         "",

//       status,

//       dueDate:
//         task?.dueDate ??
//         task?.DueDate ??
//         null,

//       dueTime:
//         task?.dueTime ??
//         task?.DueTime ??
//         null,

//       isTimeBased:
//         task?.isTimeBased ??
//         task?.IsTimeBased ??
//         false,

//       groupId:
//         task?.groupId ??
//         task?.GroupId ??
//         groupId,

//       createdBy:
//         task?.createdBy ??
//         task?.CreatedBy ??
//         null,

//       createdByName:
//         task?.createdByName ||
//         task?.CreatedByName ||
//         "",

//       assignedTo:
//         task?.assignedTo ??
//         task?.AssignedTo ??
//         null,

//       assignedToName:
//         task?.assignedToName ||
//         task?.AssignedToName ||
//         "",

//       mentions:
//         Array.isArray(task?.mentions)
//           ? task.mentions
//           : Array.isArray(task?.Mentions)
//           ? task.Mentions
//           : [],

//       latitude:
//         task?.latitude ??
//         task?.Latitude ??
//         null,

//       longitude:
//         task?.longitude ??
//         task?.Longitude ??
//         null,

//       geofenceEnabled:
//         task?.geofenceEnabled ??
//         task?.GeofenceEnabled ??
//         false,

//       geofenceRadiusMeters:
//         task?.geofenceRadiusMeters ??
//         task?.GeofenceRadiusMeters ??
//         200,

//       isGroupArrival:
//         task?.isGroupArrival ??
//         task?.IsGroupArrival ??
//         false,

//       // Task 4 — calculated blocked state (additive; the stored
//       // status above is never replaced by "Blocked").
//       isBlocked:
//         task?.isBlocked ??
//         task?.IsBlocked ??
//         false,

//       blockedReason:
//         task?.blockedReason ??
//         task?.BlockedReason ??
//         null,

//       incompleteDependencies:
//         Array.isArray(task?.incompleteDependencies)
//           ? task.incompleteDependencies
//           : Array.isArray(task?.IncompleteDependencies)
//           ? task.IncompleteDependencies
//           : [],

//       // Recurring group task (carried by /Task/group/{id}/dashboard).
//       isRecurring:
//         task?.isRecurring ??
//         task?.IsRecurring ??
//         false,

//       recurrenceType:
//         task?.recurrenceType ??
//         task?.RecurrenceType ??
//         null,

//       destinationName:
//         task?.destinationName ||
//         task?.DestinationName ||
//         "",

//       destinationAddress:
//         task?.destinationAddress ||
//         task?.DestinationAddress ||
//         "",

//       groupArrivalStatus:
//         task?.groupArrivalStatus ??
//         task?.GroupArrivalStatus ??
//         null,

//     };
//   }, [groupId]);

//   const fetchGroupData = useCallback(
//     async (showLoader = true) => {
//       if (
//         groupId === null ||
//         groupId === undefined ||
//         String(groupId).trim() === ""
//       ) {
//         setLoading(false);

//         Alert.alert(
//           "Group Error",
//           "Group ID was not provided."
//         );

//         return;
//       }

//       try {
//         if (showLoader) {
//           setLoading(true);
//         }

//         const response = await apiFetch(
//           `/Task/group/${encodeURIComponent(
//             groupId
//           )}/dashboard`
//         );

//         console.log(
//           "GROUP DASHBOARD API RESPONSE:",
//           response
//         );

//         const responseGroupId =
//           response?.groupId ??
//           response?.GroupId ??
//           groupId;

//         const responseGroupName =
//           response?.groupName ||
//           response?.GroupName ||
//           routeGroupName;

//         const responseMembers =
//           Array.isArray(response?.members)
//             ? response.members
//             : Array.isArray(response?.Members)
//             ? response.Members
//             : [];

//         const responseTasks =
//           Array.isArray(response?.tasks)
//             ? response.tasks
//             : Array.isArray(response?.Tasks)
//             ? response.Tasks
//             : [];

//         console.log(
//           "GROUP ID:",
//           responseGroupId
//         );

//         console.log(
//           "GROUP NAME:",
//           responseGroupName
//         );

//         console.log(
//           "GROUP MEMBERS:",
//           responseMembers
//         );

//         console.log(
//           "GROUP TASKS:",
//           responseTasks
//         );

//         setGroupName(
//           String(
//             responseGroupName
//           ).toUpperCase()
//         );

//         let resolvedCreator = null;
//         const directFlag = response?.isCreator ?? response?.IsCreator;
//         const storedUserId = await AsyncStorage.getItem("userId");

//         if (typeof directFlag === "boolean") {
//           resolvedCreator = directFlag;
//         } else if (storedUserId) {
//           let creatorId = response?.createdBy ?? response?.CreatedBy ?? null;

//           if (creatorId === null) {
//             try {
//               const groupsResponse = await apiFetch("/Task/groups");
//               const list = Array.isArray(groupsResponse?.data)
//                 ? groupsResponse.data
//                 : [];
//               const match = list.find(
//                 (item) => String(item?.id ?? item?.Id) === String(groupId)
//               );
//               creatorId = match?.createdBy ?? match?.CreatedBy ?? null;
//             } catch (error) {
//               console.log("Creator lookup failed:", error);
//             }
//           }

//           if (creatorId !== null) {
//             resolvedCreator = Number(creatorId) === Number(storedUserId);
//           }
//         }

//         setIsCreator(resolvedCreator);

//         setMembers(
//           responseMembers.map(
//             normalizeMember
//           )
//         );

//         setTasks(
//           responseTasks.map(
//             normalizeTask
//           )
//         );

//         const responseActivity = Array.isArray(
//           response?.recentActivity
//         )
//           ? response.recentActivity
//           : Array.isArray(response?.RecentActivity)
//           ? response.RecentActivity
//           : [];

//         setActivity(
//           responseActivity.map((item, index) => ({
//             id: item?.id ?? `activity-${index}`,
//             type: String(item?.type || ''),
//             message:
//               item?.message || 'Group activity',
//             senderName:
//               item?.senderName || 'Group Member',
//             taskTitle: item?.taskTitle || '',
//             time: item?.sentAt
//               ? new Date(item.sentAt).toLocaleString()
//               : 'Just now',
//           })),
//         );
//       } catch (error) {
//         console.log(
//           "Fetch Group Dashboard Error:",
//           error
//         );

//         if (
//           error?.message !==
//             "Authentication required" &&
//           error?.message !==
//             "Session expired"
//         ) {
//           Alert.alert(
//             "Error",
//             error?.message ||
//               "Failed to load group dashboard."
//           );
//         }

//         setTasks([]);
//       } finally {
//         setLoading(false);
//       }
//     },
//     [
//       apiFetch,
//       groupId,
//       normalizeTask,
//       routeGroupName,
//     ]
//   );

//   useEffect(() => {
//     fetchGroupData(true);
//   }, [fetchGroupData]);

//   useEffect(() => {
//     const unsubscribe =
//       navigation.addListener(
//         "focus",
//         () => {
//           fetchGroupData(false);
//         }
//       );

//     return unsubscribe;
//   }, [
//     navigation,
//     fetchGroupData,
//   ]);

//   const handleRefresh = async () => {
//     try {
//       setRefreshing(true);

//       await fetchGroupData(false);
//     } finally {
//       setRefreshing(false);
//     }
//   };

//   const handleAddTimeTask = () => {
//     navigation.navigate(
//       "AddTaskTimeBased",
//       {
//         groupId: Number(groupId),
//         groupName,
//       }
//     );
//   };

//   const handleAddNonTimeTask = () => {
//     navigation.navigate(
//       "AddTaskNonTimeBased",
//       {
//         groupId: Number(groupId),
//         groupName,
//       }
//     );
//   };

//   const handleMembers = () => {
//     navigation.navigate(
//       "GroupMembersScreen",
//       {
//         groupId: Number(groupId),
//         groupName,
//       }
//     );
//   };

//   const handleTaskPress = (task) => {
//     navigation.navigate(
//       "TaskGroupOverviewScreen",
//       {
//         task,
//         groupId: Number(groupId),
//         groupName,
//       }
//     );
//   };

//   const handleAddMember = () => {
//     if (members.length >= MAX_GROUP_MEMBERS) {
//       Alert.alert(
//         "Group Full",
//         `A group can have a maximum of ${MAX_GROUP_MEMBERS} members, including the creator.`
//       );
//       return;
//     }

//     navigation.navigate(
//       "AddMember",
//       {
//         groupId: Number(groupId),
//         groupName,
//       }
//     );
//   };

//   const confirmDeleteGroup = async () => {
//     if (deleting) return;

//     setDeleting(true);
//     try {
//       await apiFetch(
//         `/Task/group/${encodeURIComponent(groupId)}`,
//         { method: "DELETE" }
//       );

//       Alert.alert(
//         "Group Deleted",
//         `"${groupName}" and all its tasks have been deleted.`,
//         [
//           {
//             text: "OK",
//             onPress: () => navigation.goBack(),
//           },
//         ]
//       );
//     } catch (error) {
//       if (
//         error?.message !== "Authentication required" &&
//         error?.message !== "Session expired"
//       ) {
//         Alert.alert(
//           "Error",
//           error?.message || "Failed to delete group."
//         );
//       }
//     } finally {
//       setDeleting(false);
//     }
//   };

//   const handleDeleteGroup = () => {
//     if (!isCreator || deleting) return;

//     Alert.alert(
//       "Delete Group",
//       `Delete "${groupName}"? All of its tasks and members will be removed. This cannot be undone.`,
//       [
//         { text: "Cancel", style: "cancel" },
//         {
//           text: "Delete",
//           style: "destructive",
//           onPress: confirmDeleteGroup,
//         },
//       ]
//     );
//   };

//   const confirmLeaveGroup = async () => {
//     if (leaving) return;

//     setLeaving(true);
//     try {
//       await apiFetch(
//         `/Task/group/${encodeURIComponent(groupId)}/leave`,
//         { method: "POST" }
//       );

//       Alert.alert(
//         "Left Group",
//         `You left "${groupName}".`,
//         [{ text: "OK", onPress: () => navigation.goBack() }]
//       );
//     } catch (error) {
//       if (
//         error?.message !== "Authentication required" &&
//         error?.message !== "Session expired"
//       ) {
//         Alert.alert(
//           "Error",
//           error?.message || "Failed to exit group."
//         );
//       }
//     } finally {
//       setLeaving(false);
//     }
//   };

//   const handleLeaveGroup = () => {
//     if (isCreator !== false || leaving) return;

//     Alert.alert(
//       "Exit Group",
//       `Exit "${groupName}"? Tasks you picked will go back to the group for others to pick.`,
//       [
//         { text: "Cancel", style: "cancel" },
//         {
//           text: "Exit",
//           style: "destructive",
//           onPress: confirmLeaveGroup,
//         },
//       ]
//     );
//   };

//   const primaryColor =
//     theme.primary || "#2563EB";

//   const cardBg =
//     theme.card || "#FFFFFF";

//   const textColor =
//     theme.text || "#0F172A";

//   const subTextColor =
//     theme.subText || "#64748B";

//   const borderColor =
//     theme.border || "#E2E8F0";

//   const inputBg =
//     theme.inputBg ||
//     (theme.bg === "#000000" ||
//     theme.bg === "#0F172A"
//       ? "#1E293B"
//       : "#F8FAFC");

//   const isDark =
//     theme.bg === "#000000" ||
//     theme.bg === "#0F172A";

//   const completedTasks =
//     tasks.filter(
//       (task) =>
//         String(
//           task.status
//         ).toLowerCase() === "done" ||
//         String(
//           task.status
//         ).toLowerCase() === "completed"
//     );

//   const pendingTasks =
//     tasks.filter(
//       (task) =>
//         String(
//           task.status
//         ).toLowerCase() !== "done" &&
//         String(
//           task.status
//         ).toLowerCase() !== "completed"
//     );

//   // Task 4 — blocked tasks are a subset of the pending ones
//   // (their stored status stays Pending; "Blocked" is calculated).
//   const blockedTasks = tasks.filter(
//     (task) => isTaskBlocked(task)
//   );

//   const visibleTasks =
//     taskView === "completed" ? completedTasks : pendingTasks;

//   return (
//     <SafeAreaView
//       style={[
//         styles.container,
//         {
//           backgroundColor:
//             theme.bg,
//         },
//       ]}
//     >
//       <StatusBar
//         barStyle={
//           isDark
//             ? "light-content"
//             : "dark-content"
//         }
//         backgroundColor={theme.bg}
//       />

//       <View
//         style={[
//           styles.header,
//           {
//             backgroundColor:
//               theme.bg,
//             borderBottomColor:
//               borderColor,
//           },
//         ]}
//       >
//         <TouchableOpacity
//           style={styles.backButton}
//           onPress={() =>
//             navigation.goBack()
//           }
//           activeOpacity={0.7}
//         >
//           <Icon
//             name="arrow-back"
//             size={24}
//             color={textColor}
//           />
//         </TouchableOpacity>

//         <View
//           style={styles.headerCenter}
//         >
//           <Text
//             style={[
//               styles.headerTitle,
//               {
//                 color: textColor,
//               },
//             ]}
//             numberOfLines={1}
//           >
//             {groupName}
//           </Text>

//           <Text
//             style={[
//               styles.headerSubtitle,
//               {
//                 color: subTextColor,
//               },
//             ]}
//           >
//             Group Dashboard
//           </Text>
//         </View>

//         <View style={styles.headerActions}>
//           {isCreator === true && (
//             <TouchableOpacity
//               style={styles.headerAddButton}
//               onPress={handleDeleteGroup}
//               disabled={deleting}
//               activeOpacity={0.7}
//               testID="group-delete-button"
//             >
//               {deleting ? (
//                 <ActivityIndicator size="small" color="#DC2626" />
//               ) : (
//                 <Icon name="trash-outline" size={22} color="#DC2626" />
//               )}
//             </TouchableOpacity>
//           )}

//           {isCreator === false && (
//             <TouchableOpacity
//               style={styles.headerAddButton}
//               onPress={handleLeaveGroup}
//               disabled={leaving}
//               activeOpacity={0.7}
//               testID="group-leave-button"
//             >
//               {leaving ? (
//                 <ActivityIndicator size="small" color="#DC2626" />
//               ) : (
//                 <Icon name="exit-outline" size={22} color="#DC2626" />
//               )}
//             </TouchableOpacity>
//           )}

//           {isCreator !== null && (
//             <TouchableOpacity
//               style={styles.headerAddButton}
//               onPress={handleAddMember}
//               activeOpacity={0.7}
//             >
//               <Icon
//                 name="person-add-outline"
//                 size={23}
//                 color={primaryColor}
//               />
//             </TouchableOpacity>
//           )}
//         </View>
//       </View>

//       <ScrollView
//         showsVerticalScrollIndicator={
//           false
//         }
//         contentContainerStyle={
//           styles.content
//         }
//         refreshControl={
//           <RefreshControl
//             refreshing={refreshing}
//             onRefresh={
//               handleRefresh
//             }
//           />
//         }
//       >
//         <View
//           style={
//             styles.responsiveWrapper
//           }
//         >
//           <View
//             style={[
//               styles.groupCard,
//               {
//                 backgroundColor:
//                   cardBg,
//                 borderColor:
//                   borderColor,
//               },
//             ]}
//           >
//             <View
//               style={[
//                 styles.groupIcon,
//                 {
//                   backgroundColor:
//                     primaryColor,
//                 },
//               ]}
//             >
//               <Icon
//                 name="people"
//                 size={30}
//                 color="#FFFFFF"
//               />
//             </View>

//             <View
//               style={styles.groupInfo}
//             >
//               <Text
//                 style={[
//                   styles.groupTitle,
//                   {
//                     color:
//                       textColor,
//                   },
//                 ]}
//                 numberOfLines={1}
//               >
//                 {groupName}
//               </Text>

//               <Text
//                 style={[
//                   styles.groupSubtitle,
//                   {
//                     color:
//                       subTextColor,
//                   },
//                 ]}
//               >
//                 Group task management
//               </Text>
//             </View>
//           </View>

//           <TouchableOpacity
//             style={[
//               styles.membersCard,
//               {
//                 backgroundColor:
//                   cardBg,
//                 borderColor:
//                   borderColor,
//               },
//             ]}
//             onPress={
//               handleMembers
//             }
//             activeOpacity={0.75}
//           >
//             <View
//               style={[
//                 styles.membersIcon,
//                 {
//                   backgroundColor:
//                     inputBg,
//                 },
//               ]}
//             >
//               <Icon
//                 name="people-outline"
//                 size={25}
//                 color={primaryColor}
//               />
//             </View>

//             <View
//               style={styles.membersInfo}
//             >
//               <Text
//                 style={[
//                   styles.membersTitle,
//                   {
//                     color:
//                       textColor,
//                   },
//                 ]}
//               >
//                 Total Group Members
//               </Text>

//               <Text
//                 style={[
//                   styles.membersCount,
//                   {
//                     color:
//                       primaryColor,
//                   },
//                 ]}
//               >
//                 {members.length}
//               </Text>
//             </View>

//             <Icon
//               name="chevron-forward"
//               size={22}
//               color={subTextColor}
//             />
//           </TouchableOpacity>

//           {/* ==================================================
//               RECENT ACTIVITY (pick / ignore / mention / create
//               / done / forward events)
//           ================================================== */}

//           {activity.length > 0 && (
//             <View style={styles.activityContainer}>
//               <View
//                 style={styles.sectionHeader}
//               >
//                 <Text
//                   style={[
//                     styles.sectionTitle,
//                     {
//                       color:
//                         textColor,
//                     },
//                   ]}
//                 >
//                   Recent Activity
//                 </Text>

//                 <Text
//                   style={[
//                     styles.taskCount,
//                     {
//                       color:
//                         subTextColor,
//                     },
//                   ]}
//                 >
//                   {activity.length} events
//                 </Text>
//               </View>

//               {activity.slice(0, 6).map(item => (
//                 <View
//                   key={item.id}
//                   style={[
//                     styles.activityRow,
//                     {
//                       backgroundColor:
//                         cardBg || '#FFFFFF',
//                     },
//                   ]}
//                 >
//                   <View
//                     style={[
//                       styles.activityIcon,
//                       {
//                         backgroundColor:
//                           item.type === 'TaskVolunteerPicked'
//                             ? '#EDE9FE'
//                             : item.type === 'TaskPicked'
//                             ? '#D1FAE5'
//                             : item.type === 'TaskIgnored'
//                             ? '#FEE2E2'
//                             : item.type === 'Mention'
//                             ? '#CFFAFE'
//                             : item.type === 'TaskDone'
//                             ? '#DCFCE7'
//                             : item.type === 'TaskCreated'
//                             ? '#DBEAFE'
//                             : '#FEF3C7',
//                       },
//                     ]}
//                   >
//                     <Icon
//                       name={
//                         item.type === 'TaskVolunteerPicked'
//                           ? 'swap-horizontal-outline'
//                           : item.type === 'TaskPicked'
//                           ? 'hand-left-outline'
//                           : item.type === 'TaskIgnored'
//                           ? 'close-circle-outline'
//                           : item.type === 'Mention'
//                           ? 'at-outline'
//                           : item.type === 'TaskDone'
//                           ? 'checkmark-done-outline'
//                           : item.type === 'TaskCreated'
//                           ? 'add-circle-outline'
//                           : 'arrow-redo-outline'
//                       }
//                       size={16}
//                       color={
//                         item.type === 'TaskVolunteerPicked'
//                           ? '#6D28D9'
//                           : item.type === 'TaskPicked'
//                           ? '#047857'
//                           : item.type === 'TaskIgnored'
//                           ? '#B91C1C'
//                           : item.type === 'Mention'
//                           ? '#0E7490'
//                           : item.type === 'TaskDone'
//                           ? '#166534'
//                           : item.type === 'TaskCreated'
//                           ? '#1D4ED8'
//                           : '#B45309'
//                       }
//                     />
//                   </View>

//                   <View style={styles.activityText}>
//                     <Text
//                       numberOfLines={2}
//                       style={[
//                         styles.activityMessage,
//                         {
//                           color: textColor,
//                         },
//                       ]}
//                     >
//                       {item.message}
//                     </Text>

//                     <Text
//                       numberOfLines={1}
//                       style={[
//                         styles.activityTime,
//                         {
//                           color: subTextColor,
//                         },
//                       ]}
//                     >
//                       {item.time}
//                     </Text>
//                   </View>
//                 </View>
//               ))}
//             </View>
//           )}

//           <View
//             style={styles.sectionHeader}
//           >
//             <Text
//               style={[
//                 styles.sectionTitle,
//                 {
//                   color:
//                     textColor,
//                 },
//               ]}
//             >
//               Group Tasks
//             </Text>

//             <Text
//               style={[
//                 styles.taskCount,
//                 {
//                   color:
//                     subTextColor,
//                 },
//               ]}
//             >
//               {pendingTasks.length} active
//             </Text>
//           </View>

//           <View
//             style={styles.statsRow}
//           >
//             <View
//               style={[
//                 styles.statCard,
//                 {
//                   backgroundColor:
//                     cardBg,
//                   borderColor:
//                     borderColor,
//                 },
//               ]}
//             >
//               <Text
//                 style={[
//                   styles.statNumber,
//                   {
//                     color:
//                       primaryColor,
//                   },
//                 ]}
//               >
//                 {pendingTasks.length}
//               </Text>

//               <Text
//                 style={[
//                   styles.statLabel,
//                   {
//                     color:
//                       subTextColor,
//                   },
//                 ]}
//               >
//                 Pending
//               </Text>
//             </View>

//             <View
//               style={[
//                 styles.statCard,
//                 {
//                   backgroundColor:
//                     cardBg,
//                   borderColor:
//                     borderColor,
//                 },
//               ]}
//             >
//               <Text
//                 style={[
//                   styles.statNumber,
//                   {
//                     color:
//                       "#16A34A",
//                   },
//                 ]}
//               >
//                 {completedTasks.length}
//               </Text>

//               <Text
//                 style={[
//                   styles.statLabel,
//                   {
//                     color:
//                       subTextColor,
//                   },
//                 ]}
//               >
//                 Completed
//               </Text>
//             </View>

//             <View
//               style={[
//                 styles.statCard,
//                 {
//                   backgroundColor:
//                     cardBg,
//                   borderColor:
//                     borderColor,
//                 },
//               ]}
//             >
//               <Text
//                 style={[
//                   styles.statNumber,
//                   {
//                     color:
//                       "#D97706",
//                   },
//                 ]}
//               >
//                 {blockedTasks.length}
//               </Text>

//               <Text
//                 style={[
//                   styles.statLabel,
//                   {
//                     color:
//                       subTextColor,
//                   },
//                 ]}
//               >
//                 Blocked
//               </Text>
//             </View>
//           </View>

//           <View
//             style={[
//               styles.viewToggleRow,
//               { backgroundColor: cardBg, borderColor: borderColor },
//             ]}
//           >
//             {[
//               { key: "pending", label: "Pending", count: pendingTasks.length },
//               { key: "completed", label: "Completed", count: completedTasks.length },
//             ].map((option) => {
//               const active = taskView === option.key;
//               return (
//                 <TouchableOpacity
//                   key={option.key}
//                   style={[
//                     styles.viewToggleButton,
//                     active && { backgroundColor: primaryColor },
//                   ]}
//                   onPress={() => setTaskView(option.key)}
//                   activeOpacity={0.7}
//                   testID={`task-view-${option.key}`}
//                 >
//                   <Text
//                     style={[
//                       styles.viewToggleText,
//                       { color: active ? "#FFFFFF" : subTextColor },
//                     ]}
//                   >
//                     {option.label} ({option.count})
//                   </Text>
//                 </TouchableOpacity>
//               );
//             })}
//           </View>

//           {loading ? (
//             <View
//               style={
//                 styles.loadingContainer
//               }
//             >
//               <ActivityIndicator
//                 size="large"
//                 color={
//                   primaryColor
//                 }
//               />

//               <Text
//                 style={[
//                   styles.loadingText,
//                   {
//                     color:
//                       subTextColor,
//                   },
//                 ]}
//               >
//                 Loading group...
//               </Text>
//             </View>
//           ) : visibleTasks.length === 0 ? (
//             <View
//               style={[
//                 styles.emptyCard,
//                 {
//                   backgroundColor:
//                     cardBg,
//                   borderColor:
//                     borderColor,
//                 },
//               ]}
//             >
//               <Icon
//                 name="clipboard-outline"
//                 size={50}
//                 color={
//                   subTextColor
//                 }
//               />

//               <Text
//                 style={[
//                   styles.emptyTitle,
//                   {
//                     color:
//                       textColor,
//                   },
//                 ]}
//               >
//                 {taskView === "completed"
//                   ? "No Completed Tasks"
//                   : completedTasks.length > 0
//                   ? "All Tasks Done"
//                   : "No Group Tasks"}
//               </Text>

//               <Text
//                 style={[
//                   styles.emptyText,
//                   {
//                     color:
//                       subTextColor,
//                   },
//                 ]}
//               >
//                 Add a task to this
//                 group to get started.
//               </Text>
//             </View>
//           ) : (
//             <View>
//               {visibleTasks.map(
//                 (task, index) => {
//                   const isCompleted =
//                     String(
//                       task.status
//                     ).toLowerCase() ===
//                       "done" ||
//                     String(
//                       task.status
//                     ).toLowerCase() ===
//                       "completed";

//                   return (
//                     <TouchableOpacity
//                       key={String(
//                         task.id ??
//                           index
//                       )}
//                       style={[
//                         styles.taskCard,
//                         {
//                           backgroundColor:
//                             cardBg,
//                           borderColor:
//                             borderColor,
//                         },
//                       ]}
//                       onPress={() =>
//                         handleTaskPress(
//                           task
//                         )
//                       }
//                       activeOpacity={
//                         0.75
//                       }
//                     >
//                       <View
//                         style={[
//                           styles.taskIcon,
//                           {
//                             backgroundColor:
//                               task.isTimeBased
//                                 ? primaryColor
//                                 : "#7C3AED",
//                           },
//                         ]}
//                       >
//                         <Icon
//                           name={
//                             task.isTimeBased
//                               ? "time-outline"
//                               : "clipboard-outline"
//                           }
//                           size={22}
//                           color="#FFFFFF"
//                         />
//                       </View>

//                       <View
//                         style={
//                           styles.taskInfo
//                         }
//                       >
//                         <Text
//                           style={[
//                             styles.taskTitle,
//                             {
//                               color:
//                                 textColor,
//                             },
//                           ]}
//                           numberOfLines={
//                             2
//                           }
//                         >
//                           {task.title}
//                         </Text>

//                         {task.description ? (
//                           <Text
//                             style={[
//                               styles.taskDescription,
//                               {
//                                 color:
//                                   subTextColor,
//                               },
//                             ]}
//                             numberOfLines={
//                               2
//                             }
//                           >
//                             {
//                               task.description
//                             }
//                           </Text>
//                         ) : null}

//                         <View
//                           style={
//                             styles.taskMeta
//                           }
//                         >
//                           {task.dueDate ? (
//                             <View
//                               style={
//                                 styles.metaItem
//                               }
//                             >
//                               <Icon
//                                 name="calendar-outline"
//                                 size={14}
//                                 color={
//                                   subTextColor
//                                 }
//                               />

//                               <Text
//                                 style={[
//                                   styles.metaText,
//                                   {
//                                     color:
//                                       subTextColor,
//                                   },
//                                 ]}
//                               >
//                                 {
//                                   task.dueDate
//                                 }
//                               </Text>
//                             </View>
//                           ) : null}

//                           {task.dueTime ? (
//                             <View
//                               style={
//                                 styles.metaItem
//                               }
//                             >
//                               <Icon
//                                 name="time-outline"
//                                 size={14}
//                                 color={
//                                   subTextColor
//                                 }
//                               />

//                               <Text
//                                 style={[
//                                   styles.metaText,
//                                   {
//                                     color:
//                                       subTextColor,
//                                   },
//                                 ]}
//                               >
//                                 {
//                                   task.dueTime
//                                 }
//                               </Text>
//                             </View>
//                           ) : null}
//                         </View>

//                         {task.createdByName ? (
//                           <Text
//                             style={[
//                               styles.createdByText,
//                               {
//                                 color:
//                                   subTextColor,
//                               },
//                             ]}
//                             numberOfLines={
//                               1
//                             }
//                           >
//                             Created by:{" "}
//                             {
//                               task.createdByName
//                             }
//                           </Text>
//                         ) : null}

//                         {/* Task 4 — calculated blocked state */}
//                         <BlockedTaskBadge task={task} />

//                         {task.assignedToName ? (
//                           <Text
//                             style={[
//                               styles.assignedText,
//                               {
//                                 color:
//                                   primaryColor,
//                               },
//                             ]}
//                             numberOfLines={
//                               1
//                             }
//                           >
//                             Assigned to:{" "}
//                             {
//                               task.assignedToName
//                             }
//                           </Text>
//                         ) : null}

//                         {task.mentions?.length >
//                         0 ? (
//                           <Text
//                             style={[
//                               styles.mentionText,
//                               {
//                                 color:
//                                   "#7C3AED",
//                               },
//                             ]}
//                             numberOfLines={
//                               2
//                             }
//                           >
//                             Mentioned:{" "}
//                             {task.mentions
//                               .map(
//                                 (
//                                   mention
//                                 ) =>
//                                   mention?.mentionedUserName ||
//                                   mention?.MentionedUserName ||
//                                   ""
//                               )
//                               .filter(
//                                 Boolean
//                               )
//                               .join(
//                                 ", "
//                               )}
//                           </Text>
//                         ) : null}

//                         {/* Recurring group task (additive chip, reuses the
//                             existing arrival-chip styling). */}
//                         {task.isRecurring ? (
//                           <View
//                             style={[
//                               styles.arrivalChip,
//                               { borderColor: "#7C3AED" },
//                             ]}
//                           >
//                             <Icon
//                               name="repeat"
//                               size={13}
//                               color="#7C3AED"
//                             />

//                             <Text
//                               style={[
//                                 styles.arrivalChipText,
//                                 { color: "#7C3AED" },
//                               ]}
//                             >
//                               {`REPEATS ${String(
//                                 task.recurrenceType || ""
//                               ).toUpperCase()}`.trim()}
//                             </Text>
//                           </View>
//                         ) : null}

//                         {task.isGroupArrival ? (
//                           <TouchableOpacity
//                             onPress={(event) => {
//                               event?.stopPropagation?.();
//                               navigation.navigate("GroupArrivalScreen", {
//                                 taskId: Number(task.id),
//                                 title: task.title,
//                               });
//                             }}
//                             activeOpacity={0.75}
//                             style={[styles.arrivalChip, { borderColor: "#099D9F" }]}
//                           >
//                             <Icon
//                               name="people-outline"
//                               size={13}
//                               color="#099D9F"
//                             />

//                             <Text
//                               style={[
//                                 styles.arrivalChipText,
//                                 { color: "#099D9F" },
//                               ]}
//                             >
//                               {task.groupArrivalStatus === "AllArrived"
//                                 ? "EVERYONE ARRIVED"
//                                 : "VIEW ARRIVALS"}
//                             </Text>
//                           </TouchableOpacity>
//                         ) : null}
//                       </View>

//                       <View
//                         style={[
//                           styles.statusBadge,
//                           {
//                             backgroundColor:
//                               isCompleted
//                                 ? "#DCFCE7"
//                                 : inputBg,
//                           },
//                         ]}
//                       >
//                         <Text
//                           style={[
//                             styles.statusText,
//                             {
//                               color:
//                                 isCompleted
//                                   ? "#16A34A"
//                                   : primaryColor,
//                             },
//                           ]}
//                         >
//                           {
//                             task.status
//                           }
//                         </Text>
//                       </View>
//                     </TouchableOpacity>
//                   );
//                 }
//               )}
//             </View>
//           )}

//           <View
//             style={
//               styles.actionSection
//             }
//           >
//             <Text
//               style={[
//                 styles.actionTitle,
//                 {
//                   color:
//                     textColor,
//                 },
//               ]}
//             >
//               Add Group Task
//             </Text>

//             <View
//               style={styles.actionRow}
//             >
//               <TouchableOpacity
//                 style={[
//                   styles.actionButton,
//                   {
//                     backgroundColor:
//                       primaryColor,
//                   },
//                 ]}
//                 onPress={
//                   handleAddTimeTask
//                 }
//                 activeOpacity={0.8}
//               >
//                 <Icon
//                   name="time-outline"
//                   size={22}
//                   color="#FFFFFF"
//                 />

//                 <Text
//                   style={
//                     styles.actionButtonText
//                   }
//                 >
//                   Time Based
//                 </Text>
//               </TouchableOpacity>

//               <TouchableOpacity
//                 style={[
//                   styles.actionButton,
//                   {
//                     backgroundColor:
//                       "#7C3AED",
//                   },
//                 ]}
//                 onPress={
//                   handleAddNonTimeTask
//                 }
//                 activeOpacity={0.8}
//               >
//                 <Icon
//                   name="clipboard-outline"
//                   size={22}
//                   color="#FFFFFF"
//                 />

//                 <Text
//                   style={
//                     styles.actionButtonText
//                   }
//                 >
//                   Non-Time
//                 </Text>
//               </TouchableOpacity>
//             </View>
//           </View>
//         </View>
//       </ScrollView>

//       <View
//         style={[
//           styles.bottom,
//           {
//             backgroundColor:
//               theme.bottomNav ||
//               (isDark
//                 ? "#1E293B"
//                 : "#0F172A"),
//             borderTopColor:
//               borderColor,
//           },
//         ]}
//       >
//         <TouchableOpacity
//           style={styles.iconBtn}
//           onPress={() =>
//             navigation.navigate(
//               "HomeDashboard"
//             )
//           }
//           activeOpacity={0.7}
//         >
//           <Icon
//             name="home"
//             size={22}
//             color="#FFFFFF"
//           />

//           <Text
//             style={
//               styles.bottomNavText
//             }
//           >
//             Home
//           </Text>
//         </TouchableOpacity>

//         <TouchableOpacity
//           style={styles.iconBtn}
//           onPress={
//             handleMembers
//           }
//           activeOpacity={0.7}
//         >
//           <Icon
//             name="people"
//             size={22}
//             color="#FFFFFF"
//           />

//           <Text
//             style={
//               styles.bottomNavText
//             }
//           >
//             Members
//           </Text>
//         </TouchableOpacity>

//         <TouchableOpacity
//           style={styles.iconBtn}
//           onPress={() =>
//             navigation.navigate(
//               "TimeBasedHistoryScreen"
//             )
//           }
//           activeOpacity={0.7}
//         >
//           <Icon
//             name="time"
//             size={22}
//             color="#FFFFFF"
//           />

//           <Text
//             style={
//               styles.bottomNavText
//             }
//           >
//             History
//           </Text>
//         </TouchableOpacity>

//         <TouchableOpacity
//           style={styles.iconBtn}
//           onPress={() =>
//             navigation.navigate(
//               "SettingScreen"
//             )
//           }
//           activeOpacity={0.7}
//         >
//           <Icon
//             name="settings"
//             size={22}
//             color="#FFFFFF"
//           />

//           <Text
//             style={
//               styles.bottomNavText
//             }
//           >
//             Settings
//           </Text>
//         </TouchableOpacity>
//       </View>
//     </SafeAreaView>
//   );
// };

// export default GroupDashboard;

// const styles = StyleSheet.create({
//   container: {
//     flex: 1,
//   },

//   header: {
//     height: 70,
//     flexDirection: "row",
//     alignItems: "center",
//     paddingHorizontal: 14,
//     borderBottomWidth: 1,
//   },

//   backButton: {
//     width: 44,
//     height: 44,
//     alignItems: "center",
//     justifyContent: "center",
//     borderRadius: 22,
//   },

//   headerCenter: {
//     flex: 1,
//     alignItems: "center",
//     paddingHorizontal: 10,
//   },

//   headerTitle: {
//     fontSize: 17,
//     fontWeight: "800",
//     textTransform: "uppercase",
//   },

//   headerSubtitle: {
//     fontSize: 11,
//     marginTop: 2,
//   },

//   headerAddButton: {
//     width: 44,
//     height: 44,
//     borderRadius: 22,
//     alignItems: "center",
//     justifyContent: "center",
//   },

//   headerActions: {
//     flexDirection: "row",
//     alignItems: "center",
//   },

//   content: {
//     paddingHorizontal: 16,
//     paddingTop: 16,
//     paddingBottom: 100,
//   },

//   responsiveWrapper: {
//     width: "100%",
//     maxWidth: 650,
//     alignSelf: "center",
//   },

//   groupCard: {
//     minHeight: 90,
//     borderRadius: 16,
//     borderWidth: 1,
//     padding: 16,
//     flexDirection: "row",
//     alignItems: "center",
//     marginBottom: 14,
//     elevation: 2,
//     shadowColor: "#000",
//     shadowOffset: {
//       width: 0,
//       height: 2,
//     },
//     shadowOpacity: 0.05,
//     shadowRadius: 4,
//   },

//   groupIcon: {
//     width: 58,
//     height: 58,
//     borderRadius: 29,
//     alignItems: "center",
//     justifyContent: "center",
//     marginRight: 13,
//   },

//   groupInfo: {
//     flex: 1,
//   },

//   groupTitle: {
//     fontSize: 20,
//     fontWeight: "800",
//   },

//   groupSubtitle: {
//     fontSize: 12,
//     marginTop: 4,
//   },

//   membersCard: {
//     minHeight: 78,
//     borderRadius: 15,
//     borderWidth: 1,
//     paddingHorizontal: 14,
//     flexDirection: "row",
//     alignItems: "center",
//     marginBottom: 20,
//   },

//   membersIcon: {
//     width: 48,
//     height: 48,
//     borderRadius: 24,
//     alignItems: "center",
//     justifyContent: "center",
//     marginRight: 12,
//   },

//   membersInfo: {
//     flex: 1,
//   },

//   membersTitle: {
//     fontSize: 13,
//     fontWeight: "700",
//   },

//   membersCount: {
//     fontSize: 22,
//     fontWeight: "800",
//     marginTop: 2,
//   },

//   sectionHeader: {
//     flexDirection: "row",
//     alignItems: "center",
//     justifyContent: "space-between",
//     marginBottom: 10,
//   },

//   activityContainer: {
//     marginBottom: 18,
//   },

//   activityRow: {
//     flexDirection: 'row',
//     alignItems: 'center',
//     borderRadius: 12,
//     padding: 10,
//     marginTop: 8,
//     gap: 10,
//   },

//   activityIcon: {
//     width: 32,
//     height: 32,
//     borderRadius: 16,
//     justifyContent: 'center',
//     alignItems: 'center',
//   },

//   activityText: {
//     flex: 1,
//   },

//   activityMessage: {
//     fontSize: 12,
//     fontWeight: '600',
//     letterSpacing: 0.15,
//   },

//   activityTime: {
//     fontSize: 10,
//     marginTop: 2,
//     letterSpacing: 0.15,
//   },

//   sectionTitle: {
//     fontSize: 18,
//     fontWeight: "800",
//   },

//   taskCount: {
//     fontSize: 12,
//   },

//   viewToggleRow: {
//     flexDirection: "row",
//     borderWidth: 1,
//     borderRadius: 12,
//     padding: 4,
//     marginBottom: 14,
//   },
//   viewToggleButton: {
//     flex: 1,
//     paddingVertical: 10,
//     borderRadius: 9,
//     alignItems: "center",
//   },
//   viewToggleText: {
//     fontSize: 14,
//     fontWeight: "600",
//   },
//   statsRow: {
//     flexDirection:
//       width < 360
//         ? "column"
//         : "row",
//     gap: 10,
//     marginBottom: 14,
//   },

//   statCard: {
//     flex: 1,
//     minHeight: 76,
//     borderRadius: 14,
//     borderWidth: 1,
//     padding: 12,
//     alignItems: "center",
//     justifyContent: "center",
//   },

//   statNumber: {
//     fontSize: 23,
//     fontWeight: "800",
//   },

//   statLabel: {
//     fontSize: 11,
//     marginTop: 3,
//   },

//   loadingContainer: {
//     minHeight: 220,
//     alignItems: "center",
//     justifyContent: "center",
//   },

//   loadingText: {
//     marginTop: 10,
//     fontSize: 13,
//   },

//   emptyCard: {
//     minHeight: 220,
//     borderRadius: 16,
//     borderWidth: 1,
//     alignItems: "center",
//     justifyContent: "center",
//     padding: 20,
//     marginBottom: 20,
//   },

//   emptyTitle: {
//     fontSize: 17,
//     fontWeight: "800",
//     marginTop: 12,
//   },

//   emptyText: {
//     fontSize: 12,
//     marginTop: 5,
//     textAlign: "center",
//   },

//   taskCard: {
//     minHeight: 105,
//     borderRadius: 15,
//     borderWidth: 1,
//     padding: 12,
//     flexDirection: "row",
//     alignItems: "flex-start",
//     marginBottom: 10,
//     elevation: 1,
//   },

//   taskIcon: {
//     width: 44,
//     height: 44,
//     borderRadius: 22,
//     alignItems: "center",
//     justifyContent: "center",
//     marginRight: 11,
//   },

//   taskInfo: {
//     flex: 1,
//     paddingRight: 5,
//   },

//   taskTitle: {
//     fontSize: 15,
//     fontWeight: "750",
//   },

//   taskDescription: {
//     fontSize: 11,
//     lineHeight: 16,
//     marginTop: 4,
//   },

//   taskMeta: {
//     flexDirection: "row",
//     flexWrap: "wrap",
//     marginTop: 7,
//     gap: 10,
//   },

//   metaItem: {
//     flexDirection: "row",
//     alignItems: "center",
//     gap: 4,
//   },

//   metaText: {
//     fontSize: 10,
//   },

//   createdByText: {
//     fontSize: 10,
//     fontWeight: "600",
//     marginTop: 6,
//   },

//   assignedText: {
//     fontSize: 10,
//     fontWeight: "700",
//     marginTop: 4,
//   },

//   mentionText: {
//     fontSize: 10,
//     fontWeight: "700",
//     marginTop: 4,
//   },

//   statusBadge: {
//     borderRadius: 20,
//     paddingHorizontal: 8,
//     paddingVertical: 5,
//     alignSelf: "flex-start",
//   },

//   statusText: {
//     fontSize: 9,
//     fontWeight: "800",
//     textTransform: "uppercase",
//   },

//   arrivalChip: {
//     flexDirection: "row",
//     alignItems: "center",
//     alignSelf: "flex-start",
//     gap: 4,
//     marginTop: 7,
//     paddingHorizontal: 8,
//     paddingVertical: 4,
//     borderRadius: 20,
//     borderWidth: 1,
//   },

//   arrivalChipText: {
//     fontSize: 9,
//     fontWeight: "800",
//     letterSpacing: 0.3,
//   },

//   actionSection: {
//     marginTop: 10,
//   },

//   actionTitle: {
//     fontSize: 16,
//     fontWeight: "800",
//     marginBottom: 10,
//   },

//   actionRow: {
//     flexDirection:
//       width < 360
//         ? "column"
//         : "row",
//     gap: 10,
//   },

//   actionButton: {
//     flex: 1,
//     minHeight: 52,
//     borderRadius: 13,
//     flexDirection: "row",
//     alignItems: "center",
//     justifyContent: "center",
//     paddingHorizontal: 12,
//     gap: 8,
//     elevation: 2,
//   },

//   actionButtonText: {
//     color: "#FFFFFF",
//     fontSize: 13,
//     fontWeight: "800",
//   },

//   bottom: {
//     position: "absolute",
//     left: 0,
//     right: 0,
//     bottom: 0,
//     height: 65,
//     flexDirection: "row",
//     justifyContent: "space-around",
//     alignItems: "center",
//     borderTopWidth: 1,
//     elevation: 10,
//   },

//   iconBtn: {
//     flex: 1,
//     minHeight: 48,
//     alignItems: "center",
//     justifyContent: "center",
//     paddingVertical: 5,
//   },

//   bottomNavText: {
//     color: "#FFFFFF",
//     fontSize: 10,
//     fontWeight: "600",
//     marginTop: 3,
//   },
// });






























































































