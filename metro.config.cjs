const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
config.resolver.blockList = [
  /server_dist[\\/].*/,
  /uploads[\\/].*/,
  /attached_assets[\\/].*/,
  /.*\.log$/,
  /.*\.err$/,
  /tmpclaude-.*/,
  /[\\/]__tests__[\\/].*/,
  /\.test\.[jt]sx?$/,
];

module.exports = config;
