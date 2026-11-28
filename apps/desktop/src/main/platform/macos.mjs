export const platform = {
  trayAsset: 'trayTemplate.png',
  loginSettings(app) { return app.getLoginItemSettings().openAtLogin; },
  setStartup(app, enabled) { app.setLoginItemSettings({ openAtLogin: enabled }); },
};
