import { Request, Response } from 'express';

import { useBallDontLieApi } from '@api';
import { localCache } from '@cache';
import { getPlayerFromHeadshotData } from '@controllers/game/helpers';
import { getPlayerGamesWithData } from '@controllers/player/helpers';
import { getStatPerGameTotal } from '@controllers/games/helpers';
import {
  getPlayerGameStatsByPlayerAndSeason,
  getPlayerGameStatsByTeamAndSeason,
  getPlayerHeadshots,
} from '@data/services';
import { NBAGameStatsWithTeamIds, NBAPlayerStat } from '@types';
import { parseMinutes } from '@utils/parseMinutes';

const ballDontLie = useBallDontLieApi();

const getPlayer = async (req: Request, res: Response) => {
  try {
    const playerId = Number(req.params.playerId);

    const cachedPlayer = localCache.get(`player_${playerId}`);
    if (cachedPlayer) {
      return cachedPlayer;
    }

    const [player, playerHeadshots] = await Promise.all([
      ballDontLie.nba.getPlayer(playerId),
      getPlayerHeadshots(),
    ]);

    const headshot = getPlayerFromHeadshotData({
      playerHeadshots,
      statLeader: { type: 'player', player: player.data, total: 0 },
    });

    const result = {
      ...player,
      data: {
        ...player.data,
        headshot: headshot?.PreferredHostedHeadshotUrl ?? null,
      },
    };

    localCache.set(`player_${playerId}`, result, 24 * 60 * 60 * 1000);

    return result;
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
};

const getPlayerSeasonStats = async (req: Request, res: Response) => {
  try {
    const playerId = Number(req.params.playerId);
    const season = Number(req.params.season);

    const cacheKey = `player_stats_${playerId}_${season}`;
    const cachedStats = localCache.get(cacheKey);
    if (cachedStats) {
      return cachedStats;
    }

    const [storedStats, teams, playerHeadshots] = await Promise.all([
      getPlayerGameStatsByPlayerAndSeason({ playerId, season }),
      ballDontLie.nba.getTeams(),
      getPlayerHeadshots(),
    ]);

    const playerGameStatsBySeasonData = (
      storedStats.length
        ? storedStats
        : (
            await ballDontLie.nba.getStats({
              per_page: 100,
              player_ids: [playerId],
              seasons: [season],
            })
          ).data
    ) as NBAGameStatsWithTeamIds[];

    const playedStats = playerGameStatsBySeasonData.filter(
      (stat) =>
        stat.game.status === 'Final' && !stat.game.postseason && parseMinutes(stat.min) > 0,
    );
    const gamesPlayed = getPlayerGamesWithData({ gameStats: playedStats }).length;

    const seasonAverages = [playedStats];
    const ppg = getStatPerGameTotal({ gamesPlayed, gameStats: seasonAverages, stat: 'pts' });
    const apg = getStatPerGameTotal({ gamesPlayed, gameStats: seasonAverages, stat: 'ast' });
    const rpg = getStatPerGameTotal({ gamesPlayed, gameStats: seasonAverages, stat: 'reb' });
    const spg = getStatPerGameTotal({ gamesPlayed, gameStats: seasonAverages, stat: 'stl' });
    const bpg = getStatPerGameTotal({ gamesPlayed, gameStats: seasonAverages, stat: 'blk' });
    const topg = getStatPerGameTotal({
      gamesPlayed,
      gameStats: seasonAverages,
      stat: 'turnover',
    });

    const player =
      playerGameStatsBySeasonData[0]?.player ??
      (await ballDontLie.nba.getPlayer(playerId)).data;

    const headshot = getPlayerFromHeadshotData({
      playerHeadshots,
      statLeader: { type: 'player', player, total: 0 },
    });
    const opponents = new Map(teams.data.map((team) => [team.id, team.abbreviation]));

    const games = [...playerGameStatsBySeasonData]
      .sort((a, b) => (a.game.date < b.game.date ? 1 : -1))
      .map((stat) => {
        const isHome = stat.team.id === stat.game.home_team_id;
        const teamScore = isHome ? stat.game.home_team_score : stat.game.visitor_team_score;
        const opponentScore = isHome ? stat.game.visitor_team_score : stat.game.home_team_score;
        const opponentId = isHome ? stat.game.visitor_team_id : stat.game.home_team_id;

        return {
          id: stat.game.id,
          date: stat.game.date,
          postseason: stat.game.postseason,
          min: Math.round(parseMinutes(stat.min) * 10) / 10,
          pts: stat.pts,
          reb: stat.reb,
          ast: stat.ast,
          stl: stat.stl,
          blk: stat.blk,
          turnover: stat.turnover,
          win: stat.game.status === 'Final' ? teamScore > opponentScore : null,
          teamScore,
          opponentScore,
          opponent: opponents.get(opponentId) ?? null,
        };
      });

    const result = {
      data: {
        player,
        headshot: headshot?.PreferredHostedHeadshotUrl ?? null,
        ppg,
        apg,
        rpg,
        spg,
        bpg,
        topg,
        games,
      },
    };

    localCache.set(cacheKey, result, 12 * 60 * 60 * 1000);

    return result;
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
};

const getPlayerStatsByTeamAndSeason = async (
  req: Request,
  res: Response,
): Promise<
  | {
      data: NBAPlayerStat[];
    }
  | undefined
> => {
  try {
    const season = Number(req.params.season);
    const teamId = Number(req.params.teamId);
    let playerStatsReturn: NBAPlayerStat[] = [];

    const playerGameStats = await getPlayerGameStatsByTeamAndSeason({
      season,
      teamId,
    });

    const gameIds = playerGameStats
      .filter(
        (playerGameStat) =>
          playerGameStat.game.status === 'Final' &&
          !playerGameStat.game.postseason &&
          parseMinutes(playerGameStat.min) > 0,
      )
      .map((playerGameStat) => playerGameStat.game.id);

    const gamesPlayed = Array.from(new Set(gameIds)).length;

    const teamMin = getStatPerGameTotal({
      gamesPlayed,
      gameStats: [playerGameStats],
      isTotal: true,
      stat: 'min',
    });

    const teamFga = getStatPerGameTotal({
      gamesPlayed,
      gameStats: [playerGameStats],
      isTotal: true,
      stat: 'fga',
    });

    const teamFta = getStatPerGameTotal({
      gamesPlayed,
      gameStats: [playerGameStats],
      isTotal: true,
      stat: 'fta',
    });

    const teamTo = getStatPerGameTotal({
      gamesPlayed,
      gameStats: [playerGameStats],
      isTotal: true,
      stat: 'turnover',
    });

    const players = Array.from(
      new Map(playerGameStats.map((pgs) => [pgs.player.id, pgs.player])).values(),
    );

    players.forEach((player) => {
      const playerStats = playerGameStats.filter(
        (playerGameStat) =>
          playerGameStat.player.id === player.id &&
          playerGameStat.game.status === 'Final' &&
          !playerGameStat.game.postseason &&
          parseMinutes(playerGameStat.min) > 0,
      );
      const gameStats = [playerStats];
      const gamesPlayed = playerStats.length;

      const min = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        isTotal: true,
        stat: 'min',
      });

      const pts = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        isTotal: true,
        stat: 'pts',
      });

      const ppg = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        stat: 'pts',
      });
      const apg = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        stat: 'ast',
      });

      const rpg = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        stat: 'reb',
      });

      const orpg = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        stat: 'oreb',
      });

      const drpg = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        stat: 'dreb',
      });

      const spg = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        stat: 'stl',
      });

      const bpg = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        stat: 'blk',
      });

      const to = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        isTotal: true,
        stat: 'turnover',
      });

      const topg = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        stat: 'turnover',
      });

      const fgm = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        isTotal: true,
        stat: 'fgm',
      });

      const fga = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        isTotal: true,
        stat: 'fga',
      });

      const fg3m = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        isTotal: true,
        stat: 'fg3m',
      });

      const fg3a = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        isTotal: true,
        stat: 'fg3a',
      });

      const fgPct = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        stat: 'fg_pct',
      });

      const fg3Pct = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        stat: 'fg3_pct',
      });

      const ftm = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        isTotal: true,
        stat: 'ftm',
      });

      const fta = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        isTotal: true,
        stat: 'fta',
      });

      const ftPct = getStatPerGameTotal({
        gamesPlayed,
        gameStats,
        stat: 'ft_pct',
      });

      let effectiveFgPct: number | 'DNP' = 'DNP';
      let trueFgPct: number | 'DNP' = 'DNP';
      let usgRate: number | 'DNP' = 'DNP';

      if (fgm !== 'DNP' && fg3m !== 'DNP' && fga !== 'DNP') {
        effectiveFgPct = (fgm + 0.5 * fg3m) / fga;
      }

      if (pts !== 'DNP' && fga !== 'DNP' && fta !== 'DNP') {
        trueFgPct = pts / (2 * (fga + 0.44 * fta));
      }

      if (
        teamFga !== 'DNP' &&
        teamMin !== 'DNP' &&
        teamFta !== 'DNP' &&
        teamTo !== 'DNP' &&
        min !== 'DNP' &&
        fga !== 'DNP' &&
        fta !== 'DNP' &&
        to !== 'DNP'
      ) {
        usgRate =
          ((fga + 0.44 * fta + to) * (teamMin / 5)) / (min * (teamFga + 0.44 * teamFta + teamTo));
      }

      const playerStat = {
        player,
        min,
        pts,
        ppg,
        apg,
        rpg,
        orpg,
        drpg,
        spg,
        bpg,
        topg,
        fgm,
        fga,
        fgPct,
        fg3m,
        fg3a,
        fg3Pct,
        ftm,
        fta,
        ftPct,
        effectiveFgPct,
        trueFgPct,
        usgRate,
      };

      playerStatsReturn.push(playerStat);
    });

    return { data: playerStatsReturn };
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
};

export { getPlayer, getPlayerSeasonStats, getPlayerStatsByTeamAndSeason };
