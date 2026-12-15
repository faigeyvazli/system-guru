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
import { lesson as sharedBuffers } from './shared-buffers';
import { lesson as wal } from './wal';
import { lesson as checkpoints } from './checkpoints';
import { lesson as streamingReplication } from './streaming-replication';
import { lesson as rowLocks } from './row-locks';
import { lesson as lockQueue } from './lock-queue';
import { lesson as isolationLevels } from './isolation-levels';
import { lesson as deadlocks } from './deadlocks';
import { lesson as partitioning } from './partitioning';
import { lesson as parallelQuery } from './parallel-query';
import { lesson as connectionPooling } from './connection-pooling';

/**
 * Every published lesson, in reading order. The plan lives in docs/curriculum.md.
 * Add a lesson: create src/lessons/<slug>.ts (see the new-lesson skill), import it here.
 */
export const lessons: Lesson[] = [
  tablePages, updateWritesNewRow, vacuumCleansUp, xidWraparound, toast,
  btreeLevels, uuidPageSplits, indexOnlyScans, ginIndex, brinIndex,
  rowEstimates, joinStrategies, explainAnalyze, extendedStatistics,
  sharedBuffers, wal, checkpoints, streamingReplication,
  rowLocks, lockQueue, isolationLevels, deadlocks,
  partitioning, parallelQuery, connectionPooling,
];
