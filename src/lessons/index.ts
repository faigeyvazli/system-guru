import type { Lesson } from './types';
import { lesson as tablePages } from './table-pages';
import { lesson as updateWritesNewRow } from './update-writes-new-row';
import { lesson as vacuumCleansUp } from './vacuum-cleans-up';
import { lesson as xidWraparound } from './xid-wraparound';
import { lesson as toast } from './toast';
import { lesson as btreeLevels } from './btree-levels';
import { lesson as uuidPageSplits } from './uuid-page-splits';
import { lesson as indexOnlyScans } from './index-only-scans';
import { lesson as ginIndex } from './gin-index';
import { lesson as brinIndex } from './brin-index';
import { lesson as rowEstimates } from './row-estimates';
import { lesson as joinStrategies } from './join-strategies';
import { lesson as explainAnalyze } from './explain-analyze';
import { lesson as extendedStatistics } from './extended-statistics';
import { lesson as subqueries } from './subqueries';
import { lesson as ctes } from './ctes';
import { lesson as recursiveCtes } from './recursive-ctes';
import { lesson as windowFunctions } from './window-functions';
import { lesson as preparedStatements } from './prepared-statements';
import { lesson as sharedBuffers } from './shared-buffers';
import { lesson as wal } from './wal';
import { lesson as checkpoints } from './checkpoints';
import { lesson as streamingReplication } from './streaming-replication';
import { lesson as rowLocks } from './row-locks';
import { lesson as lockQueue } from './lock-queue';
import { lesson as isolationLevels } from './isolation-levels';
import { lesson as deadlocks } from './deadlocks';
import { lesson as materializedViews } from './materialized-views';
import { lesson as triggers } from './triggers';
import { lesson as foreignKeys } from './foreign-keys';
import { lesson as upsert } from './upsert';
import { lesson as sequences } from './sequences';
import { lesson as partitioning } from './partitioning';
import { lesson as parallelQuery } from './parallel-query';
import { lesson as connectionPooling } from './connection-pooling';

/**
 * Every published lesson, in reading order (module order from modules.ts). The plan lives in docs/curriculum.md.
 * Add a lesson: create src/lessons/<slug>.ts (see the new-lesson skill), import it here.
 */
export const lessons: Lesson[] = [
  // 01 disk
  tablePages, updateWritesNewRow, vacuumCleansUp, xidWraparound, toast,
  // 02 indexes
  btreeLevels, uuidPageSplits, indexOnlyScans, ginIndex, brinIndex,
  // 03 planner
  rowEstimates, joinStrategies, explainAnalyze, extendedStatistics,
  // 04 queries
  subqueries, ctes, recursiveCtes, windowFunctions, preparedStatements,
  // 05 memory
  sharedBuffers, wal, checkpoints, streamingReplication,
  // 06 locks
  rowLocks, lockQueue, isolationLevels, deadlocks,
  // 07 objects
  materializedViews, triggers, foreignKeys, upsert, sequences,
  // 08 scale
  partitioning, parallelQuery, connectionPooling,
];
