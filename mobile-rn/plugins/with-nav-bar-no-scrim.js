// Android 10+ phủ một lớp tối lên vùng vạch vuốt khi app vẽ tràn viền, làm thanh dưới của app
// trông như hai dải khác màu. Thanh dưới đã tự tô nền tới mép máy, nên tắt lớp phủ đó.
const { AndroidConfig, withAndroidStyles } = require('expo/config-plugins');

module.exports = function withNavBarNoScrim(config) {
  return withAndroidStyles(config, (cfg) => {
    cfg.modResults = AndroidConfig.Styles.assignStylesValue(cfg.modResults, {
      add: true,
      parent: AndroidConfig.Styles.getAppThemeGroup(),
      name: 'android:enforceNavigationBarContrast',
      value: 'false',
      targetApi: '29',
    });
    return cfg;
  });
};
