const EASTERN_TIME_ZONE = 'America/New_York';

export const easternParts = (date: Date) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: EASTERN_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const value = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);

  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
  };
};

const easternDate = (offsetDays: number, date = new Date()) => {
  const { year, month, day } = easternParts(date);
  const utc = new Date(Date.UTC(year, month - 1, day));
  utc.setUTCDate(utc.getUTCDate() + offsetDays);

  return utc.toISOString().slice(0, 10);
};

// Modules that read env vars at load time are imported lazily so dotenv has already run.
const syncRecentStats = async () => {
  const apiKey = process.env.BALL_DONT_LIE_API_KEY;
  const mongoUri = process.env.MONGO_URI;

  if (!apiKey || !mongoUri) {
    throw new Error('BALL_DONT_LIE_API_KEY and MONGO_URI are required');
  }

  const startDate = easternDate(-1);
  const endDate = easternDate(0);

  const { useBallDontLieApi } = await import('../api/useBallDontLieApi/useBallDontLieApi');
  const { default: addPlayerGameStats } = await import('../data/services/player-game-stats/add');
  const ballDontLie = useBallDontLieApi();

  let cursor: number | undefined;
  let total = 0;

  do {
    const response = await ballDontLie.nba.getStats({
      start_date: startDate,
      end_date: endDate,
      cursor,
      per_page: 100,
    });

    if (response.data.length > 0) {
      await addPlayerGameStats(response.data);
      total += response.data.length;
    }

    cursor = response.meta?.next_cursor;
  } while (cursor);

  console.log(`Upserted ${total} player stat rows for ${startDate} through ${endDate}`);
};

export default syncRecentStats;
