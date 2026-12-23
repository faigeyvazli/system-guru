import type { PracticeSet } from '../types';
import { alertStayedSilent } from './alert-stayed-silent';
import { budgetGoneQuietly } from './budget-gone-quietly';
import { dashboardSaysFine } from './dashboard-says-fine';
import { fasterButSameP99 } from './faster-but-same-p99';
import { logBillTripled } from './log-bill-tripled';
import { memoryAfterRelease } from './memory-after-release';
import { oneOrderFourLogs } from './one-order-four-logs';
import { pagesInOneNight } from './pages-in-one-night';
import { slowTraceMissing } from './slow-trace-missing';
import { traceEndsEarly } from './trace-ends-early';
import { trafficSpikeAtDeploy } from './traffic-spike-at-deploy';
import { whatToBuildFirst } from './what-to-build-first';

export const observability: PracticeSet = {
  course: 'observability',
  versions: 'Prometheus 3.5 to 3.16, Alertmanager 0.28 to 0.35, OpenTelemetry',
  situations: [
    dashboardSaysFine,
    memoryAfterRelease,
    alertStayedSilent,
    oneOrderFourLogs,
    logBillTripled,
    fasterButSameP99,
    trafficSpikeAtDeploy,
    pagesInOneNight,
    slowTraceMissing,
    traceEndsEarly,
    budgetGoneQuietly,
    whatToBuildFirst,
  ],
};
