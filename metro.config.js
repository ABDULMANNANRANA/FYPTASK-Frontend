const {getDefaultConfig, mergeConfig} = require('@react-native/metro-config');

/**
 * Metro configuration for React Native 0.87
 * Windows file-watcher stability fix
 */

const config = {
  resolver: {
    useWatchman: false,

    blockList: [
      /.*\/android\/\.gradle\/.*/,
      /.*\/android\/build\/.*/,
      /.*\/android\/app\/build\/.*/,
      /.*\/ios\/build\/.*/,
      /.*\/\.git\/.*/,
      /.*\/node_modules\/\.cache\/.*/,
    ],
  },

  watcher: {
    healthCheck: {
      enabled: false,
    },
  },
};

module.exports = mergeConfig(
  getDefaultConfig(__dirname),
  config,
);






























// const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

// /**
//  * Metro configuration
//  *
//  * Windows fix for:
//  *   "Failed to construct transformer: Error: Failed to start watch mode."
//  *
//  * Use Metro's Node-based watcher instead of Watchman, skip the watcher
//  * health-check handshake, and avoid crawling generated build folders.
//  */
// const config = {
//   // Correct location for disabling Watchman in Metro 0.87.
//   resolver: {
//     useWatchman: false,

//     blockList: [
//       /.*\/android\/\.gradle\/.*/,
//       /.*\/android\/build\/.*/,
//       /.*\/android\/app\/build\/.*/,
//       /.*\/ios\/build\/.*/,
//       /.*\/\.git\/.*/,
//     ],
//   },

//   watcher: {
//     healthCheck: {
//       enabled: false,
//     },
//   },
// };

// module.exports = mergeConfig(getDefaultConfig(__dirname), config);






// // const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

// // /**
// //  * Metro configuration
// //  * https://reactnative.dev/docs/metro
// //  *
// //  * @type {import('@react-native/metro-config').MetroConfig}
// //  */
// // const config = {};

// // module.exports = mergeConfig(getDefaultConfig(__dirname), config);
