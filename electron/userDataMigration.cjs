const fs = require('node:fs');
const path = require('node:path');

/**
 * Copy the legacy OrbitApply orbit-data directory into the renamed app's
 * userData directory exactly once. The copy is staged under a temporary name
 * and renamed into place so a crashed upgrade never leaves a partial data dir.
 */
function migrateLegacyUserData({ appDataDir, userDataDir, legacyProductName = 'OrbitApply' }) {
  const legacyDataDir = path.join(appDataDir, legacyProductName, 'orbit-data');
  const targetDataDir = path.join(userDataDir, 'orbit-data');
  if (!fs.existsSync(legacyDataDir) || fs.existsSync(targetDataDir)) return false;

  fs.mkdirSync(userDataDir, { recursive: true });
  const stagingDir = path.join(userDataDir, `.orbit-data-migrating-${process.pid}`);
  fs.rmSync(stagingDir, { recursive: true, force: true });
  try {
    fs.cpSync(legacyDataDir, stagingDir, { recursive: true });
    fs.renameSync(stagingDir, targetDataDir);
    return true;
  } catch (err) {
    fs.rmSync(stagingDir, { recursive: true, force: true });
    throw err;
  }
}

module.exports = { migrateLegacyUserData };
