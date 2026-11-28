module.exports = {
  appId: 'com.inkport.companion', productName: 'InkPort', electronVersion: '45.5.0',
  directories: { app: 'dist/companion-app', output: 'dist/releases', buildResources: 'apps/desktop/assets' },
  files: ['package.json', 'apps/desktop/src/**/*', 'apps/desktop/assets/**/*', 'packages/backend/*.mjs', '!**/*.test.mjs'],
  asar: true, npmRebuild: false,
  artifactName: 'InkPort-${version}-${os}-${arch}-unsigned.${ext}',
  mac: { target: ['dmg', 'zip'], icon: 'apps/desktop/assets/icon-macos.png', category: 'public.app-category.productivity', identity: null, hardenedRuntime: false },
  dmg: { title: 'InkPort (chưa ký)', backgroundColor: '#faf7f1' },
  win: { target: ['nsis'], icon: 'apps/desktop/assets/icon-windows.ico', verifyUpdateCodeSignature: false },
  nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true, deleteAppDataOnUninstall: false },
};
