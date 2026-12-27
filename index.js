/**
 * @format
 */

import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';
import { registerBackgroundHandler } from './src/services/push';

// FCM background handler: MUST be registered here (module scope), not inside a
// component. Android can deliver a message while no React tree is mounted
// (app closed / headless task); a component-scoped handler would miss it.
// No-ops if @react-native-firebase/messaging is not installed.
registerBackgroundHandler();

AppRegistry.registerComponent(appName, () => App);