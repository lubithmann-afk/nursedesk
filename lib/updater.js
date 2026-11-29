// Auto-update wiring, kept separate so it can be tested with a fake updater.
// Choices made on purpose to make updates dependable:
//  - always download the whole installer (differential downloads are a known source of checksum failures on retry),
//  - write every step to updater.log in the app's data folder so a failure can be diagnosed,
//  - close every window and stop the built-in AI before handing over to the installer, so no file is still in use,
//  - say which step failed (checking, downloading or installing).
const fs = require('fs');
function makeLogger(file) {
  const w = (lvl, a) => { try { fs.appendFileSync(file, new Date().toISOString() + ' ' + lvl + ' ' + a.map(x => (x && x.stack) || String(x)).join(' ') + '\n'); } catch (e) {} };
  return { info: (...a) => w('INFO', a), warn: (...a) => w('WARN', a), error: (...a) => w('ERROR', a), debug: (...a) => w('DEBUG', a) };
}
function configure(au, { setUpd, log, logFile }) {
  const st = { phase: 'check' };
  au.autoDownload = false; au.autoInstallOnAppQuit = true;   // downloaded but not restarted: it installs when you close the app
  au.disableDifferentialDownload = true;
  au.logger = log;
  au.on('checking-for-update', () => { st.phase = 'check'; setUpd({ state: 'checking' }); });
  au.on('update-available', i => setUpd({ state: 'available', version: i.version }));
  au.on('update-not-available', () => setUpd({ state: 'current' }));
  au.on('download-progress', p => setUpd({ state: 'downloading', percent: Math.round(p.percent || 0) }));
  au.on('update-downloaded', i => { st.phase = 'install'; log.info('downloaded', i && i.version); setUpd({ state: 'ready', version: i.version }); });
  au.on('error', e => { log.error('updater error in phase ' + st.phase, e); setUpd({ state: 'error', phase: st.phase, message: String((e && e.message) || e).slice(0, 240), log: logFile }); });
  return st;
}
async function download(au, st, { setUpd, log, logFile }) {
  st.phase = 'download'; setUpd({ state: 'downloading', percent: 0 });
  try { await au.downloadUpdate(); }
  catch (e) { log.error('download failed', e); setUpd({ state: 'error', phase: 'download', message: String((e && e.message) || e).slice(0, 240), log: logFile }); }
}
function installNow(au, { app, windows, stopLocal, setUpd, log, logFile }) {
  log.info('installing');
  try { stopLocal && stopLocal(); } catch (e) {}
  try { app.removeAllListeners('window-all-closed'); (windows() || []).forEach(w => { try { w.destroy(); } catch (e) {} }); } catch (e) {}
  setImmediate(() => {
    try { au.autoInstallOnAppQuit = false; au.quitAndInstall(false, true); }   // no second install attempt when the app quits          // not silent-hidden; start the app again when the install finishes
    catch (e) { log.error('install failed', e); setUpd && setUpd({ state: 'error', phase: 'install', message: String((e && e.message) || e).slice(0, 240), log: logFile }); }
  });
}
module.exports = { makeLogger, configure, download, installNow };
