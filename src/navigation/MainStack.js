import React, { useEffect } from 'react';
import { startSelfTaskReminders } from '../utils/reminderScheduler';
import { startGroupArrivalNotificationWatcher } from '../utils/notificationWatcher';
import { startAssignmentRequestWatcher } from '../utils/assignmentWatcher';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import HomeDashboard from '../screens/Tasks/HomeDashboard';
import GroupDashboard from '../screens/Tasks/GroupDashboard';

import AddTaskTimeBased from '../screens/Managment/AddTaskTimeBased';
import AddTaskNonTimeBased from '../screens/Managment/AddTaskNonTimeBased';
import EditTaskTimeBased from '../screens/Managment/EditTaskTimeBased';
import EditTaskNonTimeBased from '../screens/Managment/EditTaskNonTimeBased';
import AddTaskLocationBased from '../screens/Managment/AddTaskLocationBased';
import EditTaskLocationBased from '../screens/Managment/EditTaskLocationBased';
import EditRecurrenceScreen from '../screens/Managment/EditRecurrenceScreen';
import LocationPickerScreen from '../screens/Managment/LocationPickerScreen';
import TaskOverviewScreen from '../screens/Tasks/TaskOverviewScreen';
import ClashTaskScreen from '../screens/Tasks/ClashTaskScreen';

import AddMember from '../screens/Managment/AddMember';
import CreateGroup from '../screens/Managment/CreateGroup';
import SelectVisibilityPeopleScreen from '../screens/Managment/SelectVisibilityPeopleScreen';
import TaskGroupOverviewScreen from '../screens/Tasks/TaskGroupOverviewScreen';
import GroupArrivalScreen from '../screens/Tasks/GroupArrivalScreen';
import GroupArrivalAlarmScreen from '../screens/Tasks/GroupArrivalAlarmScreen';
import GroupMembersScreen from '../screens/Managment/GroupMember';

import ForwardTaskTo from '../screens/Managment/ForwardTaskTo';
import ContactScreen from '../screens/User/ContactScreen';
import AddContact from '../screens/User/AddContact';
import ContactProfileScreen from '../screens/User/ContactProfileScreen';

import VipPersonsScreen from '../screens/VipPersons/VipPersonsScreen';

import HistoryScreen from '../screens/Tasks/HistoryScreen';
import GroupHistoryScreen from '../screens/Tasks/GroupHistoryScreen';

import ReminderAlarmScreen from '../screens/Tasks/ReminderAlarmScreen';
import LocationReminderAlarmScreen from '../screens/Tasks/LocationReminderAlarmScreen';
import LocationDemoTripScreen from '../screens/Tasks/LocationDemoTripScreen';

// Feature 8 — nearest-member assignment (request modal + dev sim panel).
import AssignmentRequestScreen from '../screens/Tasks/AssignmentRequestScreen';
import DevGpsSimulationScreen from '../screens/Dev/DevGpsSimulationScreen';

import NotificationScreen from '../screens/User/NotificationScreen';

import GroupAttendanceScreen from '../screens/Attendance/GroupAttendanceScreen';
import CreateAttendanceSessionScreen from '../screens/Attendance/CreateAttendanceSessionScreen';
import AttendanceSessionDetailsScreen from '../screens/Attendance/AttendanceSessionDetailsScreen';
import AttendanceDemoGPSScreen from '../screens/Attendance/AttendanceDemoGPSScreen';
import AttendanceDashboardScreen from '../screens/Attendance/AttendanceDashboardScreen';
import AttendanceHistoryScreen from '../screens/Attendance/AttendanceHistoryScreen';

import SettingScreen from '../screens/User/SettingScreen';
import ChangePasswordScreen from '../screens/User/ChangePasswordScreen';
import ExportReportsScreen from '../screens/Tasks/ExportReportsScreen';

// Task Preferences (Settings -> Preferences -> Task Preferences).
// Per-user default priority / reminder / task type.
import TaskPreferences from '../screens/Tasks/TaskPreferences';

const Stack = createNativeStackNavigator();

const MainStack = () => {
  useEffect(() => {
    const stopReminders = startSelfTaskReminders();
    const stopArrivalNotifications = startGroupArrivalNotificationWatcher();
    // Feature 8: foreground poller that opens the private assignment
    // request screen the moment an offer is sent to the signed-in member.
    const stopAssignmentWatcher = startAssignmentRequestWatcher();
    return () => {
      stopReminders?.();
      stopArrivalNotifications?.();
      stopAssignmentWatcher?.();
    };
  }, []);
  return (
    <Stack.Navigator
      initialRouteName="HomeDashboard"
      screenOptions={{
        headerShown: false,
      }}
    >
      {/* =========================
          DASHBOARDS
      ========================== */}
      <Stack.Screen
        name="HomeDashboard"
        component={HomeDashboard}
      />

      <Stack.Screen
        name="GroupDashboard"
        component={GroupDashboard}
      />

      {/* =========================
          GROUP
      ========================== */}
      <Stack.Screen
        name="GroupMembersScreen"
        component={GroupMembersScreen}
      />

      <Stack.Screen
        name="AddMember"
        component={AddMember}
      />

      <Stack.Screen
        name="CreateGroup"
        component={CreateGroup}
      />

      <Stack.Screen
        name="TaskGroupOverviewScreen"
        component={TaskGroupOverviewScreen}
      />

      {/* =========================
          TASK CREATION
      ========================== */}
      <Stack.Screen
        name="AddTaskTimeBased"
        component={AddTaskTimeBased}
      />

      <Stack.Screen
        name="AddTaskNonTimeBased"
        component={AddTaskNonTimeBased}
      />

      <Stack.Screen
        name="AddTaskLocationBased"
        component={AddTaskLocationBased}
      />

      {/* Custom Task Privacy & Visibility Management — "Selected
          People" picker, used from AddTaskForm and from the task
          detail screens' inline visibility editor. */}
      <Stack.Screen
        name="SelectVisibilityPeople"
        component={SelectVisibilityPeopleScreen}
      />

      {/* =========================
          TASK EDIT
      ========================== */}
      <Stack.Screen
        name="EditTaskTimeBased"
        component={EditTaskTimeBased}
      />

      <Stack.Screen
        name="EditTaskNonTimeBased"
        component={EditTaskNonTimeBased}
      />

      <Stack.Screen
        name="EditTaskLocationBased"
        component={EditTaskLocationBased}
      />

      <Stack.Screen
        name="EditRecurrenceScreen"
        component={EditRecurrenceScreen}
      />

      <Stack.Screen
        name="LocationPickerScreen"
        component={LocationPickerScreen}
      />

      {/* =========================
          TASK DETAILS
      ========================== */}
      <Stack.Screen
        name="TaskOverviewScreen"
        component={TaskOverviewScreen}
      />

      {/* Group Arrival Alert — "has everyone turned up?" */}
      <Stack.Screen
        name="GroupArrivalScreen"
        component={GroupArrivalScreen}
      />
      <Stack.Screen
        name="GroupArrivalAlarmScreen"
        component={GroupArrivalAlarmScreen}
        options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
      />

      <Stack.Screen
        name="ClashTaskScreen"
        component={ClashTaskScreen}
      />

      {/* =========================
          FORWARD / CONTACT
      ========================== */}
      <Stack.Screen
        name="ForwardTaskTo"
        component={ForwardTaskTo}
      />

      <Stack.Screen
        name="ContactScreen"
        component={ContactScreen}
      />

      <Stack.Screen
        name="AddContact"
        component={AddContact}
      />

      <Stack.Screen
        name="ContactProfileScreen"
        component={ContactProfileScreen}
      />

      {/* =========================
          VIP PERSONS
      ========================== */}
      <Stack.Screen
        name="VipPersonsScreen"
        component={VipPersonsScreen}
      />

      {/* =========================
          HISTORY
      ========================== */}
      <Stack.Screen
        name="HistoryScreen"
        component={HistoryScreen}
      />
      <Stack.Screen
        name="GroupHistoryScreen"
        component={GroupHistoryScreen}
      />

      {/* =========================
          REMINDER
      ========================== */}
      <Stack.Screen
        name="ReminderAlarmScreen"
        component={ReminderAlarmScreen}
      />
      <Stack.Screen
        name="LocationReminderAlarmScreen"
        component={LocationReminderAlarmScreen}
        options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
      />
      <Stack.Screen
        name="LocationDemoTripScreen"
        component={LocationDemoTripScreen}
        options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
      />

      {/* =========================
          NEAREST-MEMBER ASSIGNMENT (Feature 8)
      ========================== */}
      <Stack.Screen
        name="AssignmentRequestScreen"
        component={AssignmentRequestScreen}
        options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
      />
      <Stack.Screen
        name="DevGpsSimulation"
        component={DevGpsSimulationScreen}
      />

      {/* =========================
          NOTIFICATION
      ========================== */}
      <Stack.Screen
        name="NotificationScreen"
        component={NotificationScreen}
      />

      {/* =========================
          SETTINGS
      ========================== */}
      {/* =========================
          GROUP ATTENDANCE (location-based; group tasks only)
      ========================== */}
      <Stack.Screen
        name="GroupAttendance"
        component={GroupAttendanceScreen}
      />
      <Stack.Screen
        name="CreateAttendanceSession"
        component={CreateAttendanceSessionScreen}
      />
      <Stack.Screen
        name="AttendanceSessionDetails"
        component={AttendanceSessionDetailsScreen}
      />
      <Stack.Screen
        name="AttendanceDemoGPS"
        component={AttendanceDemoGPSScreen}
      />
      <Stack.Screen
        name="AttendanceDashboard"
        component={AttendanceDashboardScreen}
      />
      <Stack.Screen
        name="AttendanceHistory"
        component={AttendanceHistoryScreen}
      />

      <Stack.Screen name="ChangePasswordScreen" component={ChangePasswordScreen} />
      <Stack.Screen name="ExportReportsScreen" component={ExportReportsScreen} />
      <Stack.Screen
        name="SettingScreen"
        component={SettingScreen}
      />
      <Stack.Screen
        name="TaskPreferences"
        component={TaskPreferences}
      />
    </Stack.Navigator>
  );
};

export default MainStack;



























// import React, { useEffect } from 'react';
// import { startSelfTaskReminders } from '../utils/reminderScheduler';
// import { startGroupArrivalNotificationWatcher } from '../utils/notificationWatcher';
// import { createNativeStackNavigator } from '@react-navigation/native-stack';

// import HomeDashboard from '../screens/Tasks/HomeDashboard';
// import GroupDashboard from '../screens/Tasks/GroupDashboard';

// import AddTaskTimeBased from '../screens/Managment/AddTaskTimeBased';
// import AddTaskNonTimeBased from '../screens/Managment/AddTaskNonTimeBased';
// import EditTaskTimeBased from '../screens/Managment/EditTaskTimeBased';
// import EditTaskNonTimeBased from '../screens/Managment/EditTaskNonTimeBased';
// import AddTaskLocationBased from '../screens/Managment/AddTaskLocationBased';
// import EditTaskLocationBased from '../screens/Managment/EditTaskLocationBased';
// import EditRecurrenceScreen from '../screens/Managment/EditRecurrenceScreen';
// import LocationPickerScreen from '../screens/Managment/LocationPickerScreen';
// import TaskOverviewScreen from '../screens/Tasks/TaskOverviewScreen';
// import ClashTaskScreen from '../screens/Tasks/ClashTaskScreen';

// import AddMember from '../screens/Managment/AddMember';
// import CreateGroup from '../screens/Managment/CreateGroup';
// import TaskGroupOverviewScreen from '../screens/Tasks/TaskGroupOverviewScreen';
// import GroupArrivalScreen from '../screens/Tasks/GroupArrivalScreen';
// import GroupArrivalAlarmScreen from '../screens/Tasks/GroupArrivalAlarmScreen';
// import GroupMembersScreen from '../screens/Managment/GroupMember';

// import ForwardTaskTo from '../screens/Managment/ForwardTaskTo';
// import ContactScreen from '../screens/User/ContactScreen';
// import AddContact from '../screens/User/AddContact';
// import ContactProfileScreen from '../screens/User/ContactProfileScreen';

// import HistoryScreen from '../screens/Tasks/HistoryScreen';

// import ReminderAlarmScreen from '../screens/Tasks/ReminderAlarmScreen';
// import LocationReminderAlarmScreen from '../screens/Tasks/LocationReminderAlarmScreen';
// import LocationDemoTripScreen from '../screens/Tasks/LocationDemoTripScreen';

// import NotificationScreen from '../screens/User/NotificationScreen';

// import SettingScreen from '../screens/User/SettingScreen';
// import ChangePasswordScreen from '../screens/User/ChangePasswordScreen';

// const Stack = createNativeStackNavigator();

// const MainStack = () => {
//   useEffect(() => {
//     const stopReminders = startSelfTaskReminders();
//     const stopArrivalNotifications = startGroupArrivalNotificationWatcher();
//     return () => {
//       stopReminders?.();
//       stopArrivalNotifications?.();
//     };
//   }, []);
//   return (
//     <Stack.Navigator
//       initialRouteName="HomeDashboard"
//       screenOptions={{
//         headerShown: false,
//       }}
//     >
//       {/* =========================
//           DASHBOARDS
//       ========================== */}
//       <Stack.Screen
//         name="HomeDashboard"
//         component={HomeDashboard}
//       />

//       <Stack.Screen
//         name="GroupDashboard"
//         component={GroupDashboard}
//       />

//       {/* =========================
//           GROUP
//       ========================== */}
//       <Stack.Screen
//         name="GroupMembersScreen"
//         component={GroupMembersScreen}
//       />

//       <Stack.Screen
//         name="AddMember"
//         component={AddMember}
//       />

//       <Stack.Screen
//         name="CreateGroup"
//         component={CreateGroup}
//       />

//       <Stack.Screen
//         name="TaskGroupOverviewScreen"
//         component={TaskGroupOverviewScreen}
//       />

//       {/* =========================
//           TASK CREATION
//       ========================== */}
//       <Stack.Screen
//         name="AddTaskTimeBased"
//         component={AddTaskTimeBased}
//       />

//       <Stack.Screen
//         name="AddTaskNonTimeBased"
//         component={AddTaskNonTimeBased}
//       />

//       <Stack.Screen
//         name="AddTaskLocationBased"
//         component={AddTaskLocationBased}
//       />

//       {/* =========================
//           TASK EDIT
//       ========================== */}
//       <Stack.Screen
//         name="EditTaskTimeBased"
//         component={EditTaskTimeBased}
//       />

//       <Stack.Screen
//         name="EditTaskNonTimeBased"
//         component={EditTaskNonTimeBased}
//       />

//       <Stack.Screen
//         name="EditTaskLocationBased"
//         component={EditTaskLocationBased}
//       />

//       <Stack.Screen
//         name="EditRecurrenceScreen"
//         component={EditRecurrenceScreen}
//       />

//       <Stack.Screen
//         name="LocationPickerScreen"
//         component={LocationPickerScreen}
//       />

//       {/* =========================
//           TASK DETAILS
//       ========================== */}
//       <Stack.Screen
//         name="TaskOverviewScreen"
//         component={TaskOverviewScreen}
//       />

//       {/* Group Arrival Alert — "has everyone turned up?" */}
//       <Stack.Screen
//         name="GroupArrivalScreen"
//         component={GroupArrivalScreen}
//       />
//       <Stack.Screen
//         name="GroupArrivalAlarmScreen"
//         component={GroupArrivalAlarmScreen}
//         options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
//       />

//       <Stack.Screen
//         name="ClashTaskScreen"
//         component={ClashTaskScreen}
//       />

//       {/* =========================
//           FORWARD / CONTACT
//       ========================== */}
//       <Stack.Screen
//         name="ForwardTaskTo"
//         component={ForwardTaskTo}
//       />

//       <Stack.Screen
//         name="ContactScreen"
//         component={ContactScreen}
//       />

//       <Stack.Screen
//         name="AddContact"
//         component={AddContact}
//       />

//       <Stack.Screen
//         name="ContactProfileScreen"
//         component={ContactProfileScreen}
//       />

//       {/* =========================
//           HISTORY
//       ========================== */}
//       <Stack.Screen
//         name="HistoryScreen"
//         component={HistoryScreen}
//       />

//       {/* =========================
//           REMINDER
//       ========================== */}
//       <Stack.Screen
//         name="ReminderAlarmScreen"
//         component={ReminderAlarmScreen}
//       />
//       <Stack.Screen
//         name="LocationReminderAlarmScreen"
//         component={LocationReminderAlarmScreen}
//         options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
//       />
//       <Stack.Screen
//         name="LocationDemoTripScreen"
//         component={LocationDemoTripScreen}
//         options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
//       />

//       {/* =========================
//           NOTIFICATION
//       ========================== */}
//       <Stack.Screen
//         name="NotificationScreen"
//         component={NotificationScreen}
//       />

//       {/* =========================
//           SETTINGS
//       ========================== */}
//       <Stack.Screen name="ChangePasswordScreen" component={ChangePasswordScreen} />
//       <Stack.Screen
//         name="SettingScreen"
//         component={SettingScreen}
//       />
//     </Stack.Navigator>
//   );
// };

// export default MainStack;

