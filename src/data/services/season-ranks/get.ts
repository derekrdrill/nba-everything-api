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
  division: string;
  wins: number;
  losses: number;
  games: number;
  points: number;
  pointsAgainst: number;
  reb: number;
  ast: number;
  stl: number;
  blk: number;
};

type FinishedGame = {
  homeTeamId: number;
  visitorTeamId: number;
  homeScore: number;
  visitorScore: number;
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
      division: string;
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
          division: { $first: '$team.division' },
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
      division: '',
      wins: 0,
      losses: 0,
      games: 0,
      points: 0,
      pointsAgainst: 0,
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
    home.pointsAgainst += game.visitorScore;
    away.pointsAgainst += game.homeScore;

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
    team.division = row.division;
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

  const recordAgainst = (teamId: number, opponentIds: Set<number>) => {
    let wins = 0;
    let losses = 0;

    games.forEach((game) => {
      if (game.homeScore == null || game.visitorScore == null || game.homeScore === game.visitorScore) {
        return;
      }

      const isHome = game.homeTeamId === teamId;
      const isAway = game.visitorTeamId === teamId;
      if (!isHome && !isAway) return;

      const opponentId = isHome ? game.visitorTeamId : game.homeTeamId;
      if (!opponentIds.has(opponentId)) return;

      const teamScore = isHome ? game.homeScore : game.visitorScore;
      const opponentScore = isHome ? game.visitorScore : game.homeScore;
      if (teamScore > opponentScore) wins += 1;
      else losses += 1;
    });

    return { wins, losses };
  };

  const winningPct = (wins: number, losses: number) =>
    wins + losses ? wins / (wins + losses) : null;

  const pctIfPlayed = (teamId: number, opponentIds: Set<number>) => {
    const record = recordAgainst(teamId, opponentIds);
    return winningPct(record.wins, record.losses);
  };

  const idsIn = (match: (team: SeasonTeam) => boolean) =>
    new Set(seasonTeams.filter(match).map((team) => team.id));

  // Break a same-record group, then start over for whoever is still tied.
  const orderTied = (group: SeasonTeam[]): SeasonTeam[][] => {
    if (group.length <= 1) return [group];

    const groupIds = new Set(group.map((team) => team.id));
    const playedEachOther = group.every((team) => {
      const record = recordAgainst(team.id, new Set([...groupIds].filter((id) => id !== team.id)));
      return record.wins + record.losses > 0;
    });
    const sameDivision = group.every((team) => team.division && team.division === group[0].division);

    const criteria: Array<(team: SeasonTeam) => number | null> = [];
    if (playedEachOther) {
      criteria.push((team) =>
        pctIfPlayed(team.id, new Set([...groupIds].filter((id) => id !== team.id))),
      );
    }
    if (sameDivision) {
      const divisionIds = idsIn(
        (team) => team.division === group[0].division && team.conference === group[0].conference,
      );
      criteria.push((team) => pctIfPlayed(team.id, new Set([...divisionIds].filter((id) => id !== team.id))));
    }
    const conferenceIds = idsIn((team) => team.conference === group[0].conference);
    criteria.push((team) =>
      pctIfPlayed(team.id, new Set([...conferenceIds].filter((id) => id !== team.id))),
    );
    criteria.push((team) => team.points - team.pointsAgainst);

    for (const criterion of criteria) {
      const scored = group.map((team) => ({ team, value: criterion(team) }));
      const distinct = new Set(scored.map((item) => item.value));
      if (distinct.size <= 1) continue;

      const buckets = new Map<number, SeasonTeam[]>();
      scored.forEach(({ team, value }) => {
        const key = value ?? Number.NEGATIVE_INFINITY;
        buckets.set(key, [...(buckets.get(key) ?? []), team]);
      });

      return [...buckets.keys()]
        .sort((a, b) => b - a)
        .flatMap((key) => {
          const bucket = buckets.get(key) ?? [];
          return bucket.length === 1 ? [bucket] : orderTied(bucket);
        });
    }

    return [group];
  };

  const conferenceRanks = new Map<number, number>();
  ['East', 'West'].forEach((conference) => {
    const byRecord = new Map<string, SeasonTeam[]>();
    seasonTeams
      .filter((team) => team.conference === conference)
      .forEach((team) => {
        const key = `${team.wins}-${team.losses}`;
        byRecord.set(key, [...(byRecord.get(key) ?? []), team]);
      });

    const recordGroups = [...byRecord.values()].sort((a, b) => {
      const pct = (team: SeasonTeam) =>
        team.wins + team.losses ? team.wins / (team.wins + team.losses) : 0;
      return pct(b[0]) - pct(a[0]) || b[0].wins - a[0].wins;
    });

    let rank = 1;
    recordGroups.forEach((recordGroup) => {
      orderTied(recordGroup).forEach((slot) => {
        slot.forEach((team) => conferenceRanks.set(team.id, rank));
        rank += slot.length;
      });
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
