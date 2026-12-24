const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { readdirSync } = require('node:fs');

// Seal Electron's nested code inside out before creating the disk image.
// A configured Developer ID signing pass takes precedence over ad hoc signing.
module.exports = async function signMac({ electronPlatformName, appOutDir, packager }) {
  if (electronPlatformName !== 'darwin') return;
  const app = join(appOutDir, packager.appInfo.productFilename + '.app');
  const codesign = (...args) => execFileSync('/usr/bin/codesign', args, { stdio: 'inherit' });
  function seal(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) seal(path);
      else if (entry.isFile() && (/\.(dylib|node)$/.test(entry.name) || entry.name === 'chrome_crashpad_handler')) {
        codesign('--force', '--sign', '-', path);
      }
    }
    if (/\.(app|framework|xpc)$/.test(dir)) codesign('--force', '--sign', '-', dir);
  }
  seal(join(app, 'Contents', 'Frameworks'));
  codesign('--force', '--sign', '-', app);
  codesign('--verify', '--deep', '--strict', '--verbose', app);
};
