/** node:test options for tests that spawn POSIX-only commands (sleep, sh, seq, chmod, signals, /bin paths). */
export const posixOnly: { skip: string | false } = {
  skip: process.platform === "win32" ? "POSIX-only command, not available on Windows" : false,
};
