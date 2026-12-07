import conn from '@data/connection';
import { PlayerGameStats } from '@data/models';

type TeamRank = {
  conferenceRank: number;
  ppgRank: number;
  rpgRank: number;
  apgRank: number;
  spgRank: number;
  bpgRank: number;
};

type SeasonTeam = {
  id: number;
  conference: string;
  wins: number;
  losses: number;
  games: number;
  points: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
};

const perGame = (total: number, games: number) => (games ? total / games : 0);

const assignRanks = (teams: SeasonTeam[], value: (team: SeasonTeam) => number) => {
  const sorted = [...teams].sort((a, b) => value(b) - value(a));
  const ranks = new Map<number, number>();

  sorted.forEach((team, index) => {
    const previous = sorted[index - 1];
    if (previous && value(previous) === value(team)) {
      ranks.set(team.id, ranks.get(previous.id) ?? index);
    } else {
      ranks.set(team.id, index + 1);
    }
  });

  return ranks;
};

async function getSeasonRanks(season: number): Promise<Map<number, TeamRank>> {
  await conn();

  const [games, counting] = await Promise.all([
    PlayerGameStats.aggregate<{
      homeTeamId: number;
      visitorTeamId: number;
      homeScore: number;
      visitorScore: number;
    }>([
      { $match: { 'game.season': season, 'game.postseason': { $ne: true }, 'game.status': 'Final' } },
      {
        $group: {
          _id: '$game.id',
          homeTeamId: { $first: '$game.home_team_id' },
          visitorTeamId: { $first: '$game.visitor_team_id' },
          homeScore: { $first: '$game.home_team_score' },
          visitorScore: { $first: '$game.visitor_team_score' },
        },
      },
    ]),
    PlayerGameStats.aggregate<{
      _id: number;
      conference: string;
      reb: number;
      ast: number;
      stl: number;
      blk: number;
    }>([
      { $match: { 'game.season': season, 'game.postseason': { $ne: true }, 'game.status': 'Final' } },
      {
        $group: {
          _id: '$team.id',
          conference: { $first: '$team.conference' },
          reb: { $sum: '$reb' },
          ast: { $sum: '$ast' },
          stl: { $sum: '$stl' },
          blk: { $sum: '$blk' },
        },
      },
    ]),
  ]);

  const teams = new Map<number, SeasonTeam>();
  const ensure = (teamId: number): SeasonTeam => {
    const existing = teams.get(teamId);
    if (existing) return existing;

    const created: SeasonTeam = {
      id: teamId,
      conference: '',
      wins: 0,
      losses: 0,
      games: 0,
      points: 0,
      reb: 0,
      ast: 0,
      stl: 0,
      blk: 0,
    };
    teams.set(teamId, created);
    return created;
  };

  games.forEach((game) => {
    if (game.homeScore == null || game.visitorScore == null || game.homeScore === game.visitorScore) {
      return;
    }

    const home = ensure(game.homeTeamId);
    const away = ensure(game.visitorTeamId);
    home.games += 1;
    away.games += 1;
    home.points += game.homeScore;
    away.points += game.visitorScore;

    if (game.homeScore > game.visitorScore) {
      home.wins += 1;
      away.losses += 1;
    } else {
      away.wins += 1;
      home.losses += 1;
    }
  });

  counting.forEach((row) => {
    const team = ensure(row._id);
    team.conference = row.conference;
    team.reb = row.reb;
    team.ast = row.ast;
    team.stl = row.stl;
    team.blk = row.blk;
  });

  const seasonTeams = [...teams.values()];
  const ppgRank = assignRanks(seasonTeams, (team) => perGame(team.points, team.games));
  const rpgRank = assignRanks(seasonTeams, (team) => perGame(team.reb, team.games));
  const apgRank = assignRanks(seasonTeams, (team) => perGame(team.ast, team.games));
  const spgRank = assignRanks(seasonTeams, (team) => perGame(team.stl, team.games));
  const bpgRank = assignRanks(seasonTeams, (team) => perGame(team.blk, team.games));

  const conferenceRanks = new Map<number, number>();
  ['East', 'West'].forEach((conference) => {
    const sorted = seasonTeams
      .filter((team) => team.conference === conference)
      .sort((a, b) => {
        const aPct = a.wins + a.losses ? a.wins / (a.wins + a.losses) : 0;
        const bPct = b.wins + b.losses ? b.wins / (b.wins + b.losses) : 0;
        return bPct - aPct || b.wins - a.wins;
      });

    sorted.forEach((team, index) => {
      const previous = sorted[index - 1];
      const sameRecord =
        previous &&
        previous.wins === team.wins &&
        previous.losses === team.losses;
      conferenceRanks.set(
        team.id,
        sameRecord ? (conferenceRanks.get(previous.id) ?? index) : index + 1,
      );
    });
  });

  return new Map(
    seasonTeams.map((team) => [
      team.id,
      {
        conferenceRank: conferenceRanks.get(team.id) ?? 0,
        ppgRank: ppgRank.get(team.id) ?? 0,
        rpgRank: rpgRank.get(team.id) ?? 0,
        apgRank: apgRank.get(team.id) ?? 0,
        spgRank: spgRank.get(team.id) ?? 0,
        bpgRank: bpgRank.get(team.id) ?? 0,
      },
    ]),
  );
}

export type { TeamRank };
export default getSeasonRanks;
