// Learn more https://docs.expo.dev/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

// React Native Paper loads the full Material Community icon set for its own
// icons. Hand it the app's small set instead (src/components/FarmIcons.tsx):
// saves a 270 KB name list in the JavaScript and a 1.3 MB font.
const farmIcons = path.join(__dirname, 'src/components/FarmIcons.tsx');
// The names Paper tries, in order (react-native-paper/src/components/MaterialCommunityIcon.tsx).
const PAPER_ICON_MODULES = new Set([
  '@react-native-vector-icons/material-design-icons',
  '@expo/vector-icons/MaterialCommunityIcons',
  'react-native-vector-icons/MaterialCommunityIcons',
]);
const resolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (PAPER_ICON_MODULES.has(moduleName)) {
    return { type: 'sourceFile', filePath: farmIcons };
  }
  return (resolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
