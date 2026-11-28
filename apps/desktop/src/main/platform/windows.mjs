export const platform = {
  trayAsset: 'tray-windows.png',
  loginSettings(app) { return app.getLoginItemSettings({ path: process.execPath, args: ['--hidden'] }).openAtLogin; },
  setStartup(app, enabled) { app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath, args: ['--hidden'] }); },
};
