import type { PracticeSet } from '../types';
import { chargedTwice } from './charged-twice';
import { confirmedThenGone } from './confirmed-then-gone';
import { endlessRebalance } from './endless-rebalance';
import { idleWorkers } from './idle-workers';
import { kafkaOrRabbitmq } from './kafka-or-rabbitmq';
import { oneSlowPartition } from './one-slow-partition';
import { orderWithoutEvent } from './order-without-event';
import { publishersBlocked } from './publishers-blocked';
import { renamedField } from './renamed-field';
import { retryStorm } from './retry-storm';
import { shippedBeforePaid } from './shipped-before-paid';
import { stuckOnOneMessage } from './stuck-on-one-message';

export const messaging: PracticeSet = {
  course: 'messaging',
  versions: 'Kafka 4.0 to 4.4, RabbitMQ 4.0 to 4.4',
  situations: [
    chargedTwice,
    idleWorkers,
    oneSlowPartition,
    stuckOnOneMessage,
    shippedBeforePaid,
    renamedField,
    orderWithoutEvent,
    endlessRebalance,
    confirmedThenGone,
    retryStorm,
    publishersBlocked,
    kafkaOrRabbitmq,
  ],
};
