import syncRecentStats, { easternParts } from './syncRecentStats';

const INTERVAL_MS = 30 * 60 * 1000;
const WINDOW_START_HOUR = 20;
const WINDOW_END_HOUR = 4;

const isInSyncWindow = (date = new Date()) => {
  const { hour, minute } = easternParts(date);
  const minutes = hour * 60 + minute;

  return minutes >= WINDOW_START_HOUR * 60 || minutes <= WINDOW_END_HOUR * 60;
};

let running = false;

const runIfInWindow = async () => {
  if (running || !isInSyncWindow()) return;

  running = true;
  try {
    await syncRecentStats();
  } catch (error) {
    console.error('Recent stats sync failed', error);
  } finally {
    running = false;
  }
};

// Only web.1 syncs so multiple dynos don't repeat the same pull. Set SYNC_RECENT_STATS=true to run it locally.
const scheduleRecentStatsSync = () => {
  const enabled = process.env.DYNO === 'web.1' || process.env.SYNC_RECENT_STATS === 'true';
  if (!enabled) return;

  console.log('Recent stats sync scheduled every 30 minutes, 8:00pm–4:00am Eastern');
  void runIfInWindow();
  setInterval(() => void runIfInWindow(), INTERVAL_MS);
};

export default scheduleRecentStatsSync;
