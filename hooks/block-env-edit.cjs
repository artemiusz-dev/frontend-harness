// PreToolUse (Edit|Write): denies edits to real environment files such as `.env` and `.env.local`.
// Bash redirects (`echo x > .env`) are not covered: this hook only sees Edit and Write payloads.
// Configure with `hooks.blockEnvEdit`, `hooks.envFilePatterns` and `hooks.envFileAllow`.
const { loadConfig } = require('./lib/config.cjs');

let input = '';
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => {
  let filePath;
  try {
    filePath = JSON.parse(input).tool_input?.file_path;
  } catch {
    process.exit(0);
  }
  if (!filePath) process.exit(0);

  const { hooks } = loadConfig().config;
  if (!hooks.blockEnvEdit) process.exit(0);

  // Lowercase first: Windows/macOS filesystems resolve .ENV to the same file.
  const base = (filePath.split(/[\\/]/).pop() || '').toLowerCase();
  const allowed = hooks.envFileAllow.map((name) => name.toLowerCase());
  let isEnvFile = false;
  for (const pattern of hooks.envFilePatterns) {
    try {
      if (new RegExp(pattern, 'i').test(base)) isEnvFile = true;
    } catch {
      // A bad pattern in the config must not break every edit; skip it.
    }
  }

  if (isEnvFile && !allowed.includes(base)) {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: `Blocked: ${base} holds real environment values — edit it manually, don't let an agent touch it.`,
        },
      }),
    );
  }
  process.exit(0);
});
