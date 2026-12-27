'use strict';
/** 应用数据目录（与 Python 版 orgile/config.py app_data_dir 一致）。 */

const os = require('os');
const path = require('path');

function appDataDir() {
  if (process.platform === 'win32') {
    const base = process.env.LOCALAPPDATA ||
      path.join(process.env.USERPROFILE || os.homedir(), 'AppData', 'Local');
    return path.join(base, 'Orgile');
  }
  const xdg = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(xdg, 'orgile');
}

module.exports = { appDataDir };
