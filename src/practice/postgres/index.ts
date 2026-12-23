import type { PracticeSet } from '../types';
import { alterTableOutage } from './alter-table-outage';
import { bloatedTable } from './bloated-table';
import { deadlocksAtPeak } from './deadlocks-at-peak';
import { deepPagination } from './deep-pagination';
import { deleteWithoutWhere } from './delete-without-where';
import { indexIgnored } from './index-ignored';
import { lastTicketSoldTwice } from './last-ticket-sold-twice';
import { oldLogs } from './old-logs';
import { slowParentDelete } from './slow-parent-delete';
import { slowSinceYesterday } from './slow-since-yesterday';
import { staleRead } from './stale-read';
import { tooManyClients } from './too-many-clients';

export const postgres: PracticeSet = {
  course: 'postgres',
  versions: 'PostgreSQL 14 to 19',
  situations: [
    slowSinceYesterday,
    indexIgnored,
    deepPagination,
    alterTableOutage,
    lastTicketSoldTwice,
    deadlocksAtPeak,
    bloatedTable,
    tooManyClients,
    staleRead,
    slowParentDelete,
    oldLogs,
    deleteWithoutWhere,
  ],
};
