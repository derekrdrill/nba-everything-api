import dotenv from 'dotenv';
import mongoose from 'mongoose';
import syncRecentStats from '../jobs/syncRecentStats';

dotenv.config();

syncRecentStats()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
