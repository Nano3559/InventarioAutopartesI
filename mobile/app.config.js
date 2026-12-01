module.exports = ({ config }) => {
  const allowCleartext =
    process.env.EAS_BUILD_PROFILE === 'development' ||
    process.env.EXPO_PUBLIC_ALLOW_CLEARTEXT === 'true';

  return {
    ...config,
    android: {
      ...config.android,
      usesCleartextTraffic: allowCleartext,
    },
  };
};
