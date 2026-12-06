import { NBAStats } from '@balldontlie/sdk';
import { parseMinutes } from '@utils/parseMinutes';

const getPlayerGamesWithData = ({ gameStats }: { gameStats: NBAStats[] }) => {
  return gameStats.filter((game) => parseMinutes(game.min) > 0);
};

export { getPlayerGamesWithData };
