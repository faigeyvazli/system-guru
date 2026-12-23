import type { Situation } from '../types';

export const fiveWorkloads: Situation = {
  slug: 'five-workloads',
  title: 'Five programs, one cluster: how do you run each?',
  topic: 'Design',
  level: 'Senior',
  minutes: 8,
  summary: 'A team moves to a managed Kubernetes cluster and wants to run everything as a Deployment.',
  prompt: `<p>A team of 8 moves its product to a managed Kubernetes cluster. The plan says: "Everything becomes a Deployment, to keep it simple." You are asked to review it.</p><p>These are the five programs. How would you run each one, and is there anything you would keep out of the cluster?</p>`,
  evidence: [
    {
      label: 'What the team wrote down',
      text: `A. API          HTTP, 6 copies, keeps nothing on disk.

B. Log shipper  Reads the log files of the node it runs on and sends them
                away. Nodes are added and removed every day.

C. Invoicing    Runs at 02:00 and takes 40 minutes. Two runs at the same
                time would send invoices twice.

D. Thumbnails   Takes images from a queue, 4 seconds each. At night almost
                none, at peak 10 a second. An image may be done twice.

E. PostgreSQL   One primary, 300 GB. Losing it would end the company.
                Nobody on the team has run databases before.`,
    },
  ],
  hint: 'For each one ask: how many copies, where, for how long, and what must survive a restart?',
  covers: [
    'A is a Deployment: the copies are interchangeable, spread over nodes',
    'B is a DaemonSet: one pod per node, following the nodes as they come and go',
    'C is a CronJob with <code>concurrencyPolicy: Forbid</code>, plus code that is safe to repeat',
    'D is a Deployment that scales on queue length: 10 x 4 = 40 workers at peak',
    'E stays outside, as a managed database; a StatefulSet gives a name and a disk, not failover or backups',
  ],
  answer: `<p>A Deployment is right for programs whose copies are interchangeable and never finish. That fits two of the five.</p><p>A is the classic case: 6 replicas, spread over nodes, with a readiness probe. D is one too, but the number of copies must follow the queue. At peak, 10 images a second times 4 seconds keep 40 workers busy; at night one is enough. So it scales on queue length.</p><p>B needs one copy per node, and that is a <em>DaemonSet</em>. As a Deployment, some nodes would get two copies and some none.</p><p>C has an end, so it is a <em>CronJob</em>, which starts a Job on a schedule. I set <code>concurrencyPolicy</code> to <code>Forbid</code>, so a new run does not start while the old one works. But Kubernetes promises a run only "approximately once", so the program must also record which invoices it has sent.</p><p>E I would keep out. A <em>StatefulSet</em> gives a database a fixed name and its own disk. It does not copy data, fail over, or make backups. With nobody who has run databases, I would buy a managed one. It costs more per month than a pod, and for data we cannot lose that is worth it.</p><p>Before deciding, I would ask how long each of them may be down.</p>`,
  proof: {
    intro: 'The one with the most to get wrong, C, with its limits written down.',
    code: `kubectl apply -f - <<'EOF'
apiVersion: batch/v1
kind: CronJob
metadata: { name: invoicing }
spec:
  schedule: "0 2 * * *"
  timeZone: Etc/UTC              # otherwise the control plane's zone
  concurrencyPolicy: Forbid      # skip a run while one is active
  startingDeadlineSeconds: 3600  # late by up to an hour is fine
  jobTemplate:
    spec:
      backoffLimit: 2            # then fail, and alert
      activeDeadlineSeconds: 7200
      template:
        spec:
          restartPolicy: Never
          containers:
          - { name: invoicing, image: registry.example.com/invoicing:1.8 }
EOF`,
  },
  weak: {
    says: '"PostgreSQL needs a disk, so it is a StatefulSet. Done."',
    why: 'It names the right object and stops too early. The hard parts of a database are replication, failover, backups and upgrades, and a StatefulSet does none of them. Someone has to, and this team has nobody.',
  },
  followUps: [
    {
      q: 'Why not run C as a timer inside the API?',
      a: 'The API has 6 copies, so the timer fires 6 times and the copies need a lock. A deploy at 02:10 would also stop the run halfway. A CronJob has its own pod, logs, retries and resource limits.',
    },
    {
      q: 'Can D go down to zero workers at night?',
      a: 'Kubernetes 1.37 lets the built-in autoscaler use a minimum of 0 with a metric from outside the pods, such as queue length. In older versions that is off by default, and people use an add-on such as KEDA.',
    },
    {
      q: 'Does this team need Kubernetes at all?',
      a: 'Fair question. For an API, a worker, a timer and a managed database, a simpler container platform would do, with less to learn. Kubernetes pays off with many services or several teams. Since the decision is made, a managed cluster is the right form of it.',
    },
  ],
  lessons: ['deployments', 'daemonsets-jobs', 'statefulsets'],
  sources: [
    { label: 'Workload management', href: 'https://kubernetes.io/docs/concepts/workloads/controllers/' },
    { label: 'CronJob', href: 'https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/' },
    { label: 'StatefulSets', href: 'https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/' },
    {
      label: 'Horizontal pod autoscaling',
      href: 'https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/',
    },
  ],
};
