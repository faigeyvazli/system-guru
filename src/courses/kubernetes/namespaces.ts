import type { Block, InspectorRow } from '@/lib/iso/types';
import { row, tup } from '../helpers';
import type { Lesson } from '../types';
import { K, legend } from './kinds';

/*
 * Stage: two floors. The back floor is the host's process table, one tile per process, labelled by its host PID
 * (examples: 1 is systemd, 612 dockerd, 4120 the container's sleep). The front floor holds the eight Linux namespace
 * types of process 4120, one tile each. A namespace the container got for itself is an object block; one it shares
 * with the host is a neutral block. Steps turn the focus to one namespace at a time.
 */

type Ns = 'pid' | 'net' | 'mnt' | 'uts' | 'ipc' | 'cgrp' | 'user' | 'time';
const NS: Ns[] = ['pid', 'net', 'mnt', 'uts', 'ipc', 'cgrp', 'user', 'time'];
/** What Docker gives a container by default on a cgroup v2 host: its own namespace, or the host's. */
const OWN = new Set<Ns>(['pid', 'net', 'mnt', 'uts', 'ipc', 'cgrp']);
const HIDES: Record<Ns, string> = {
  pid: 'process IDs',
  net: 'interfaces, IPs, ports',
  mnt: 'mounted filesystems',
  uts: 'hostname',
  ipc: 'shared memory, queues',
  cgrp: 'cgroup tree root',
  user: 'user and group IDs',
  time: 'boot and monotonic clocks',
};

const NS_Y = 3;
const host = (focus = false): Block[] => [
  tup('p1', 1, K.pod, '1'),
  tup('p612', 2, K.pod, '612'),
  tup('p4120', 3, K.pod, '4120', { focus }),
];
const spaces = (shown: Ns[], focus: Ns[] = []): Block[] =>
  shown.map((n) =>
    tup(`ns-${n}`, NS.indexOf(n) + 1, OWN.has(n) ? K.object : K.other, n, { y0: NS_Y, focus: focus.includes(n) }),
  );

const nsRows = (shown: Ns[], focus: Ns[] = []): InspectorRow[] =>
  shown.map((n) =>
    row(
      [n, HIDES[n], OWN.has(n) ? 'its own' : 'the host’s'],
      focus.includes(n) ? 'new' : OWN.has(n) ? 'key' : 'neutral',
      OWN.has(n) ? 'own' : 'shared',
    ),
  );

export const lesson: Lesson = {
  slug: 'namespaces',
  module: 'containers',
  title: 'A container is a process with walls',
  summary:
    'Start one container and find it in the host’s process list, then look at what it can and cannot see: its own process numbers, network, files and hostname, the host’s kernel. These walls are Linux namespaces.',
  minutes: 9,
  versions: 'Linux 5.6 and later, Docker 20.10 and later',
  prerequisites: [],
  scene: {
    floors: [
      { x: 0, y: 0, cols: 4, rows: 1, numbers: false, label: 'host · processes' },
      { x: 0, y: NS_Y, cols: 8, rows: 1, numbers: false, label: 'namespaces of PID 4120' },
    ],
    legend: legend(['pod', 'process'], ['object', 'own namespace'], ['other', 'shared with host']),
    inspector: {
      title: 'Namespaces of the container',
      hint: 'from <code>/proc/&lt;pid&gt;/ns</code>; PIDs are examples',
      columns: ['namespace', 'what it hides', 'container uses'],
    },
    steps: [
      {
        title: 'The container is a process',
        body: `<p>Start a container from the small <code>busybox</code> image that runs <code>sleep 3600</code>. Docker asks the Linux kernel to start one ordinary process. There is no second kernel and no virtual machine.</p>
<p>On the host, that process sits in the same process list as everything else, here with PID 4120, next to <code>systemd</code> (PID 1) and the Docker daemon. <code>docker inspect</code> prints its host PID. Run these on a Linux machine with Docker.</p>`,
        code: `docker run -d --name box busybox sleep 3600
docker inspect -f '{{.State.Pid}}' box
# 4120   (for example)
ps -o pid,cmd -p 4120
#   PID CMD
#  4120 sleep 3600`,
        blocks: host(true),
        rows: [],
      },
      {
        title: 'Eight kinds of walls',
        body: `<p>What makes it a container is what the process can see. Linux gives every process a set of <em>namespaces</em>: each one wraps a single kind of resource, so a process inside sees only its own copy. There are eight types.</p>
<p>Each process lists its namespaces in <code>/proc/&lt;pid&gt;/ns</code>, one link per type with an ID number. Two processes in the same namespace show the same number. Process 4120 has new numbers for six types and shares <code>user</code> and <code>time</code> with the host.</p>`,
        code: `sudo ls -l /proc/4120/ns
# cgroup -> 'cgroup:[4026532301]'
# ipc -> 'ipc:[4026532239]'
# mnt -> 'mnt:[4026532237]'
# net -> 'net:[4026532241]'
# pid -> 'pid:[4026532240]'
# user -> 'user:[4026531837]'   same as PID 1`,
        blocks: [...host(), ...spaces(NS)],
        rows: nsRows(NS),
      },
      {
        title: 'PID 4120 is PID 1 inside',
        body: `<p>The <code>pid</code> namespace gives the container its own numbering. Inside, <code>sleep</code> is PID 1, the first process, and <code>ps</code> shows nothing from the host. Outside, the same process is still PID 4120.</p>
<p>The host can see and signal every process in the container; the container cannot see the host's. PID 1 has a special job: when it exits, the kernel stops every other process in that namespace, so the container ends.</p>`,
        code: `docker exec box ps
# PID   USER     TIME  COMMAND
#     1 root      0:00 sleep 3600
#     7 root      0:00 ps`,
        blocks: [...host(true), ...spaces(NS, ['pid'])],
        rows: nsRows(NS, ['pid']),
      },
      {
        title: 'Its own files',
        body: `<p>The <code>mnt</code> namespace gives the container its own list of mounted filesystems. Docker mounts the image's files as the container's <code>/</code>, so <code>ls /</code> inside shows busybox's directories, not the host's.</p>
<p>The host's files still exist and are untouched; the container simply has no mount that reaches them. A volume or a bind mount adds one on purpose, which is how a container reads a directory from the host.</p>`,
        code: `docker exec box ls /
# bin  dev  etc  home  lib  proc  root  sys  tmp  usr  var   (busybox's, for example)
ls /
# the host's own directories, a different list`,
        blocks: [...host(), ...spaces(NS, ['mnt'])],
        rows: nsRows(NS, ['mnt']),
      },
      {
        title: 'Its own network',
        ask: {
          kind: 'pick',
          prompt: 'Two containers on one host both listen on port 80. Which namespace lets them do that?',
          answer: 'ns-net',
          explain:
            'Each <code>net</code> namespace has its own interfaces, addresses and port numbers, so a port 80 in one container never meets the port 80 in another.',
        },
        body: `<p>The <code>net</code> namespace gives the container its own network stack: its own interfaces, IP addresses, routing table and ports. Inside there is a loopback interface and an <code>eth0</code> with an address on Docker's bridge, such as 172.17.0.2.</p>
<p>Two containers can both listen on port 80, because each port 80 lives in a different namespace. The other end of <code>eth0</code> is a virtual interface on the host, which is how packets get in and out.</p>`,
        code: `docker exec box ip addr
# 1: lo: ... inet 127.0.0.1/8 scope host lo
# 2: eth0@if9: ... inet 172.17.0.2/16 ... eth0   (address is an example)`,
        blocks: [...host(), ...spaces(NS, ['net'])],
        rows: nsRows(NS, ['net']),
      },
      {
        title: 'Its own hostname',
        body: `<p>The <code>uts</code> namespace holds the hostname. Docker sets it to the first 12 characters of the container ID, so <code>hostname</code> inside answers with something like <code>3f9a1c2b7d40</code>, while the host keeps its own name.</p>
<p>The <code>ipc</code> namespace does the same for shared memory and message queues, and the <code>cgroup</code> namespace makes the container's place in the cgroup tree look like the root. Each wall is separate, so a runtime can give a process some and share others.</p>`,
        code: `docker exec box hostname
# 3f9a1c2b7d40   (the container ID, for example)
hostname
# build-host-01`,
        blocks: [...host(), ...spaces(NS, ['uts', 'ipc', 'cgrp'])],
        rows: nsRows(NS, ['uts', 'ipc', 'cgrp']),
      },
      {
        title: 'Root inside is root outside',
        body: `<p>By default Docker does not give a container its own <code>user</code> namespace. So user ID 0, root, inside the container is the same user ID 0 on the host. The walls hide things from the process, but its user IDs keep their meaning.</p>
<p>A user namespace maps IDs, so root inside can be an unprivileged user outside. Docker supports it with <code>userns-remap</code> on the daemon, and Kubernetes with <code>hostUsers: false</code> on a pod, but neither is on by default.</p>`,
        code: `docker exec box id
# uid=0(root) gid=0(root)
sudo readlink /proc/4120/ns/user /proc/1/ns/user
# user:[4026531837]
# user:[4026531837]   the same namespace as the host`,
        blocks: [...host(true), ...spaces(NS, ['user', 'time'])],
        rows: nsRows(NS, ['user', 'time']),
      },
      {
        title: 'One kernel for all',
        ask: {
          kind: 'choose',
          prompt: 'Inside the container, <code>uname -r</code> prints the kernel version. Which version is it?',
          options: [
            'The host’s kernel version',
            'The kernel that busybox ships with',
            'A version Docker picks per container',
          ],
          answer: 0,
          explain:
            'A container is a process on the host’s one kernel, and the <code>uts</code> namespace gives it its own hostname, not its own kernel release.',
        },
        body: `<p>No namespace hides the kernel. Every container on a host runs on the host's one Linux kernel, so <code>uname -r</code> prints the same version inside and outside. A kernel bug or a kernel setting affects them all.</p>
<p>Namespaces also limit what a process sees, not how much it uses. A container can still take every CPU and all the memory. Limits come from cgroups, the next lesson. Later, a pod turns out to be a few containers that share some of these namespaces.</p>`,
        code: `uname -r
# 6.8.0-45-generic   (for example)
docker exec box uname -r
# 6.8.0-45-generic`,
        blocks: [...host(), ...spaces(NS)],
        rows: nsRows(NS),
      },
    ],
  },
  takeaways: [
    'A container is an ordinary Linux process on the host, with a host PID that docker inspect prints.',
    'Namespaces decide what that process can see; Linux has eight types: cgroup, ipc, mnt, net, pid, time, user and uts.',
    'Docker gives a container its own pid, net, mnt, uts, ipc and (on cgroup v2) cgroup namespaces by default, and shares user and time with the host.',
    'Without a user namespace, root inside a container is root on the host.',
    'All containers share the host kernel, and namespaces do not limit CPU or memory; cgroups do.',
  ],
  further: [
    { label: 'namespaces(7) — Linux manual page', href: 'https://man7.org/linux/man-pages/man7/namespaces.7.html' },
    { label: 'docker container run: --cgroupns', href: 'https://docs.docker.com/reference/cli/docker/container/run/' },
    {
      label: 'Kubernetes: user namespaces',
      href: 'https://kubernetes.io/docs/concepts/workloads/pods/user-namespaces/',
    },
  ],
};
