import type { PracticeSet } from '../types';
import { configChangeIgnored } from './config-change-ignored';
import { databasePodStuck } from './database-pod-stuck';
import { drainNeverEnds } from './drain-never-ends';
import { errorsOnEveryDeploy } from './errors-on-every-deploy';
import { exit137 } from './exit-137';
import { fiveWorkloads } from './five-workloads';
import { lockedDownNamespace } from './locked-down-namespace';
import { noNewPods } from './no-new-pods';
import { pendingOnIdleNodes } from './pending-on-idle-nodes';
import { restartsWithDatabase } from './restarts-with-database';
import { serviceRefuses } from './service-refuses';
import { slowAtLowCpu } from './slow-at-low-cpu';

export const kubernetes: PracticeSet = {
  course: 'kubernetes',
  versions: 'Kubernetes 1.33 to 1.37',
  situations: [
    configChangeIgnored,
    serviceRefuses,
    pendingOnIdleNodes,
    errorsOnEveryDeploy,
    exit137,
    restartsWithDatabase,
    slowAtLowCpu,
    drainNeverEnds,
    lockedDownNamespace,
    databasePodStuck,
    noNewPods,
    fiveWorkloads,
  ],
};
