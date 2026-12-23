import type { PracticeSet } from '../types';
import { checkoutAfterTheMove } from './checkout-after-the-move';
import { everyFiveMinutes } from './every-five-minutes';
import { killedAtTwo } from './killed-at-two';
import { missingPoints } from './missing-points';
import { oneRedisForThreeJobs } from './one-redis-for-three-jobs';
import { ordersLostAfterOk } from './orders-lost-after-ok';
import { ordersWithoutEmail } from './orders-without-email';
import { paidByTwoWorkers } from './paid-by-two-workers';
import { sessionsThatStay } from './sessions-that-stay';
import { slowProductPage } from './slow-product-page';
import { twoSecondsAtThree } from './two-seconds-at-three';
import { writesRefused } from './writes-refused';

export const redis: PracticeSet = {
  course: 'redis',
  versions: 'Redis 7.2 to 8.10',
  situations: [
    slowProductPage,
    sessionsThatStay,
    missingPoints,
    checkoutAfterTheMove,
    ordersWithoutEmail,
    twoSecondsAtThree,
    writesRefused,
    everyFiveMinutes,
    killedAtTwo,
    paidByTwoWorkers,
    ordersLostAfterOk,
    oneRedisForThreeJobs,
  ],
};
