export const channel = 'inkport:command';
const commands = new Set(['status', 'connect', 'pair', 'logout', 'unpair', 'startup', 'retry', 'resetSession', 'quit', 'minimize', 'hide']);
export function validateCommand(event, window, rendererURL, method, value) {
  if (!window || window.isDestroyed() || event.sender !== window.webContents ||
      event.senderFrame !== window.webContents.mainFrame || event.senderFrame.url !== rendererURL)
    throw Error('Nguồn IPC không hợp lệ.');
  if (!commands.has(method) || (method === 'startup' ? typeof value !== 'boolean' : value !== undefined))
    throw Error('Lệnh IPC không hợp lệ.');
}
export function bindCommands(ipcMain, getWindow, rendererURL, actions) {
  ipcMain.handle(channel, async (event, method, value) => {
    try {
      validateCommand(event, getWindow(), rendererURL, method, value);
      return { ok: true, value: await actions[method](value) };
    } catch (error) { return { ok: false, error: error.publicMessage || 'Không hoàn thành thao tác. Kiểm tra trạng thái Inkport rồi thử lại.' }; }
  });
}
