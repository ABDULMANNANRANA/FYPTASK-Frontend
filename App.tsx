import 'react-native-gesture-handler';
import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import RootNavigator from './src/navigation/index'; // your stack file

import { ThemeProvider } from './src/context/ThemeContext';
import { LocationProvider } from './src/context/LocationContext';
import GeofenceWatcher from './src/components/GeofenceWatcher';
import PushNotifications from './src/components/PushNotifications';

import { navigationRef } from './src/navigation/navigationRef';

export default function App() {
  return (
    <ThemeProvider>
      <LocationProvider>
        <NavigationContainer ref={navigationRef}>
          <RootNavigator />
        </NavigationContainer>

        {/* Watches your position and raises the "you are near a saved task"
            alert. Renders nothing itself. */}
        <GeofenceWatcher />

        {/* Registers this device for Firebase Cloud Messaging and routes a
            tapped notification to the right screen. Renders nothing, and
            no-ops when Firebase is not configured (polling still delivers
            every alert - see utils/notificationWatcher.js). */}
        <PushNotifications />
      </LocationProvider>
    </ThemeProvider>
  );
}













// /**
//  * Sample React Native App
//  * https://github.com/facebook/react-native
//  *
//  * @format
//  */

// import { NewAppScreen } from '@react-native/new-app-screen';
// import { StatusBar, StyleSheet, useColorScheme, View } from 'react-native';
// import {
//   SafeAreaProvider,
//   useSafeAreaInsets,
// } from 'react-native-safe-area-context';

// function App() {
//   const isDarkMode = useColorScheme() === 'dark';

//   return (
//     <SafeAreaProvider>
//       <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
//       <AppContent />
//     </SafeAreaProvider>
//   );
// }

// function AppContent() {
//   const safeAreaInsets = useSafeAreaInsets();

//   return (
//     <View style={styles.container}>
//       <NewAppScreen
//         templateFileName="App.tsx"
//         safeAreaInsets={safeAreaInsets}
//       />
//     </View>
//   );
// }

// const styles = StyleSheet.create({
//   container: {
//     flex: 1,
//   },
// });

// export default App;













// /**
//  * Sample React Native App
//  * https://github.com/facebook/react-native
//  *
//  * @format
//  */

// import { NewAppScreen } from '@react-native/new-app-screen';
// import { StatusBar, StyleSheet, useColorScheme, View } from 'react-native';
// import {
//   SafeAreaProvider,
//   useSafeAreaInsets,
// } from 'react-native-safe-area-context';

// function App() {
//   const isDarkMode = useColorScheme() === 'dark';

//   return (
//     <SafeAreaProvider>
//       <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
//       <AppContent />
//     </SafeAreaProvider>
//   );
// }

// function AppContent() {
//   const safeAreaInsets = useSafeAreaInsets();

//   return (
//     <View style={styles.container}>
//       <NewAppScreen
//         templateFileName="App.tsx"
//         safeAreaInsets={safeAreaInsets}
//       />
//     </View>
//   );
// }

// const styles = StyleSheet.create({
//   container: {
//     flex: 1,
//   },
// });

// export default App;






















// import 'react-native-gesture-handler';
// import React from 'react';
// import { NavigationContainer } from '@react-navigation/native';
// import RootNavigator from './src/navigation/index'; // your stack file

// import { ThemeProvider } from './src/context/ThemeContext';
// import { LocationProvider } from './src/context/LocationContext';
// import GeofenceWatcher from './src/components/GeofenceWatcher';
// import { navigationRef } from './src/navigation/navigationRef';

// export default function App() {
//   return (
//     <ThemeProvider>
//       <LocationProvider>
//         <NavigationContainer ref={navigationRef}>
//           <RootNavigator />
//         </NavigationContainer>

//         {/* Watches your position and raises the "you are near a saved task"
//             alert. Renders nothing itself. */}
//         <GeofenceWatcher />
//       </LocationProvider>
//     </ThemeProvider>
//   );
// }













// // /**
// //  * Sample React Native App
// //  * https://github.com/facebook/react-native
// //  *
// //  * @format
// //  */

// // import { NewAppScreen } from '@react-native/new-app-screen';
// // import { StatusBar, StyleSheet, useColorScheme, View } from 'react-native';
// // import {
// //   SafeAreaProvider,
// //   useSafeAreaInsets,
// // } from 'react-native-safe-area-context';

// // function App() {
// //   const isDarkMode = useColorScheme() === 'dark';

// //   return (
// //     <SafeAreaProvider>
// //       <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
// //       <AppContent />
// //     </SafeAreaProvider>
// //   );
// // }

// // function AppContent() {
// //   const safeAreaInsets = useSafeAreaInsets();

// //   return (
// //     <View style={styles.container}>
// //       <NewAppScreen
// //         templateFileName="App.tsx"
// //         safeAreaInsets={safeAreaInsets}
// //       />
// //     </View>
// //   );
// // }

// // const styles = StyleSheet.create({
// //   container: {
// //     flex: 1,
// //   },
// // });

// // export default App;





























// // import 'react-native-gesture-handler';
// // import React from 'react';
// // import { NavigationContainer } from '@react-navigation/native';
// // import RootNavigator from './src/navigation/index'; // your stack file

// // import { ThemeProvider } from './src/context/ThemeContext';

// // export default function App() {
// //   return (
// //     <ThemeProvider>
// //       <NavigationContainer>
// //         <RootNavigator />
// //       </NavigationContainer>
// //     </ThemeProvider>
// //   );
// // }













// // // /**
// // //  * Sample React Native App
// // //  * https://github.com/facebook/react-native
// // //  *
// // //  * @format
// // //  */

// // // import { NewAppScreen } from '@react-native/new-app-screen';
// // // import { StatusBar, StyleSheet, useColorScheme, View } from 'react-native';
// // // import {
// // //   SafeAreaProvider,
// // //   useSafeAreaInsets,
// // // } from 'react-native-safe-area-context';

// // // function App() {
// // //   const isDarkMode = useColorScheme() === 'dark';

// // //   return (
// // //     <SafeAreaProvider>
// // //       <StatusBar barStyle={isDarkMode ? 'light-content' : 'dark-content'} />
// // //       <AppContent />
// // //     </SafeAreaProvider>
// // //   );
// // // }

// // // function AppContent() {
// // //   const safeAreaInsets = useSafeAreaInsets();

// // //   return (
// // //     <View style={styles.container}>
// // //       <NewAppScreen
// // //         templateFileName="App.tsx"
// // //         safeAreaInsets={safeAreaInsets}
// // //       />
// // //     </View>
// // //   );
// // // }

// // // const styles = StyleSheet.create({
// // //   container: {
// // //     flex: 1,
// // //   },
// // // });

// // // export default App;