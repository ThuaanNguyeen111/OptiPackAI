const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

const path = require('path');

const config = getDefaultConfig(__dirname);
// Logic dùng chung với web (packages/ops-core, TS thuần) nằm ngoài thư mục app.
const opsCore = path.resolve(__dirname, '../packages/ops-core');
config.watchFolders = [...(config.watchFolders ?? []), opsCore];
config.resolver.extraNodeModules = { ...config.resolver.extraNodeModules, '@optipack/ops-core': opsCore };

module.exports = withNativeWind(config, { input: './global.css' });
