# Curriculum: Containers and Kubernetes

Drafted 2026-12-16 as the plan for course 04; no lessons written yet. Same rules as the other courses: advanced
topics, plain language, a plain question or statement first and the technical term second. Every claim is checked
against the Kubernetes documentation (kubernetes.io/docs) or its source (`github.com/kubernetes/kubernetes`), and
for containers against the Linux man pages (`namespaces(7)`, `cgroups(7)`) and the OCI image and runtime specs. Each
lesson states the versions it was checked against. The newest Kubernetes minor release found when this plan was
drafted is 1.37; most lessons hold from 1.33 on. Where a lesson depends on a feature's stage (alpha, beta, GA), it
names the version that changed it.

The reader deploys to Kubernetes every week through a pipeline and has never looked at what happens after
`kubectl apply`.

The code panel shows shell commands (`kubectl …`, `docker …`, `crictl …`, `lsns`, `cat /sys/fs/cgroup/…`) unless a
step sets its own language. Every command runs against a local cluster (kind or minikube) with default settings.

The course is registered as planned in `src/courses/kubernetes/` (`index.ts`, and `modules.ts` with every title below
in `Module.planned`). Lessons will be files in `src/courses/kubernetes/<slug>.ts`; a `lessons.ts` will list the
reading order, and stage colours will come from a `kinds.ts`. When a lesson goes live, mark it here and remove its
title from `Module.planned`; when the first one does, set the course's `status` to `live`.

Status: `live` = published in `src/courses/kubernetes/`, blank = not written yet.

## Module 01 — What a container is

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 1 | A container is a process with walls | Linux namespaces | `namespaces` | |
| 2 | Limits the kernel enforces | cgroups, CPU and memory limits | `cgroups` | |
| 3 | An image is a stack of layers | image layers, overlay filesystem | `image-layers` | |
| 4 | What a pod adds to a container | pods, shared network namespace | `pods` | |

## Module 02 — The control plane

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 5 | Every change goes through the API server | API server, desired state, etcd | `api-server` | |
| 6 | Controllers keep fixing the difference | controllers, reconcile loops | `controllers` | |
| 7 | How a pod gets a node | scheduler, filtering and scoring | `scheduler` | |
| 8 | What runs on every node | kubelet, container runtime, CRI | `kubelet` | |
| 9 | Watching instead of asking again | watches, resource versions, informers | `watches` | |

## Module 03 — Running workloads

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 10 | A Deployment is a stack of ReplicaSets | Deployments, ReplicaSets, rollout history | `deployments` | |
| 11 | Replacing pods without downtime | rolling updates, `maxSurge`, `maxUnavailable` | `rolling-updates` | |
| 12 | Pods that keep their names | StatefulSets, stable identity | `statefulsets` | |
| 13 | One pod per node, and work that finishes | DaemonSets, Jobs | `daemonsets-jobs` | |

## Module 04 — Health and restarts

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 14 | Ready is not the same as alive | readiness, liveness and startup probes | `probes` | |
| 15 | Why a pod keeps restarting | restart policy, `CrashLoopBackOff` | `crashloop` | |
| 16 | Leaving without dropping requests | graceful termination, `SIGTERM`, `preStop` | `graceful-shutdown` | |

## Module 05 — CPU and memory

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 17 | Requests reserve, limits cap | requests, limits, QoS classes | `requests-limits` | |
| 18 | When a node runs out of memory | OOM kills, node-pressure eviction | `oom-eviction` | |
| 19 | A CPU limit slows you, it does not kill you | CPU throttling, CFS quota | `cpu-throttling` | |
| 20 | Adding pods when load grows | HorizontalPodAutoscaler | `autoscaling` | |

## Module 06 — Networking

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 21 | Every pod gets its own IP | pod network, CNI | `pod-network` | |
| 22 | A stable address for pods that move | Services, EndpointSlices, kube-proxy | `services` | |
| 23 | Finding a service by name | cluster DNS, CoreDNS | `cluster-dns` | |
| 24 | Traffic from outside the cluster | LoadBalancer, Ingress, Gateway API | `ingress-gateway` | |
| 25 | Who may talk to whom | NetworkPolicy | `network-policies` | |

## Module 07 — Configuration, storage and access

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 26 | Settings and secrets as objects | ConfigMaps, Secrets | `configmaps-secrets` | |
| 27 | Disks that outlive a pod | PersistentVolumes, claims, StorageClasses | `persistent-volumes` | |
| 28 | Who is allowed to do what | RBAC, ServiceAccounts | `rbac` | |

## Module 08 — Operating a cluster

| # | Title | Term | Slug | Status |
|---|---|---|---|---|
| 29 | Taking a node out for repair | cordon, drain, PodDisruptionBudget | `drain-pdb` | |
| 30 | Keeping pods apart or together | taints, tolerations, affinity, topology spread | `placement` | |
| 31 | Reading what went wrong | events, `kubectl describe`, logs | `debugging-pods` | |
| 32 | Lose etcd and you lose the cluster | etcd quorum, backups | `etcd-backups` | |

## What the stage draws

- **node** floors side by side, each with its pods as blocks; a pod that moves sinks on one node and drops in on
  another.
- **pod** and **container**: a pod as a slab holding its containers; container state (waiting, running, terminated)
  as colour.
- **object**: an API object (Deployment, ReplicaSet, Service) on a control-plane floor, with `points` links to what
  it owns.
- **layer**: image layers stacked as a pillar, for lesson 3.
- **packet**: a request moving from a Service to one of its pods, for Module 06.

## Links to the other courses

- Lesson 32 (etcd) points to the messaging course's `quorum-queues` lesson: both use Raft.
- Lesson 18 (OOM) points forward to the OS course, if it is written.

## Open questions

- **Course id and URL.** This plan assumes `kubernetes`, so lessons live at `/kubernetes/<slug>/`.
- **Runtime.** Commands assume containerd (`crictl`) on the node and Docker on the reader's laptop.
