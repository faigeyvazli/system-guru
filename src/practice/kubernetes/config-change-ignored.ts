import type { Situation } from '../types';

export const configChangeIgnored: Situation = {
  slug: 'config-change-ignored',
  title: 'We switched a feature off, and most customers still have it',
  topic: 'Config',
  level: 'Mid',
  minutes: 5,
  summary: 'The setting was changed in the cluster an hour ago, yet only some requests follow it.',
  prompt: `<p>The CSV export overloads our reporting system, so an hour ago we set <code>EXPORT_ENABLED</code> to <code>false</code> in the ConfigMap and applied it. The apply worked. Most customers can still export; now and then one gets "export is switched off".</p><p>Here is what the cluster shows. Why is the change only half there, and how do you finish it?</p>`,
  evidence: [
    {
      label: 'The setting, how the Deployment reads it, and the pods',
      text: `$ kubectl get configmap web-config -o jsonpath='{.data}'
{"EXPORT_ENABLED":"false"}

# from the Deployment
        envFrom:
        - configMapRef:
            name: web-config

$ kubectl get pods -l app=web
NAME                   READY   STATUS    RESTARTS   AGE
web-7f9c6d8b54-4kq2n   1/1     Running   0          9d
web-7f9c6d8b54-8xw7j   1/1     Running   0          9d
web-7f9c6d8b54-hm5tz   1/1     Running   0          25m
web-7f9c6d8b54-vp9cd   1/1     Running   0          9d`,
    },
  ],
  hint: 'Compare the age of each pod with the time of the change.',
  covers: [
    'The ConfigMap is right; the running processes have an old copy of it',
    '<code>envFrom</code> copies the values into the environment once, when the container starts',
    'Three pods are 9 days old and say <code>true</code>; the one started 25 minutes ago says <code>false</code>',
    'Now: <code>kubectl rollout restart</code>, which replaces the pods step by step',
    'For good: tie the config to the pod template, for example with a hash in the ConfigMap name',
  ],
  answer: `<p>The ConfigMap is correct, but the pods do not read it again. With <code>envFrom</code>, every key becomes an environment variable, and that copy is made once, when the container starts. Kubernetes never changes the environment of a running process.</p><p>The ages show it. Three of the four pods are 9 days old, so they started with the old value. One pod is 25 minutes old, started after the change, and has the new one. About one request in four reaches it, which is why a few customers see the export switched off.</p><p>Now I would run <code>kubectl rollout restart</code>. It replaces the pods gradually, so users should not notice.</p><p>For good, I want a config change to cause a rollout by itself. Kustomize does that by adding a hash of the content to the ConfigMap's name. New content means a new name, which changes the pod template, and a rollback finds the old config again, as long as the old ConfigMap is kept.</p><p>The price is a rollout for every change. For a switch we need within seconds, I would use a feature flag service or a mounted file that the app reads again.</p>`,
  proof: {
    intro: 'Ask each pod what it really has, then replace them.',
    code: `for p in $(kubectl get pods -l app=web -o name); do
  echo "$p $(kubectl exec $p -- printenv EXPORT_ENABLED)"
done
# three print true, the young one prints false

kubectl rollout restart deployment/web
kubectl rollout status deployment/web`,
  },
  weak: {
    says: '"I would apply the ConfigMap again," or "It needs a few minutes to spread."',
    why: 'The stored value is already right, and no waiting changes a variable in a running process. The delay of about a minute applies to ConfigMaps mounted as files.',
  },
  followUps: [
    {
      q: 'Would mounting the ConfigMap as a volume have solved it?',
      a: 'Partly. The kubelet, the agent on each node, updates mounted files, usually within a minute or so. The app must still read the file again. And a file mounted with <code>subPath</code> is never updated.',
    },
    {
      q: 'Why did one pod restart 25 minutes ago with no deploy?',
      a: 'Something replaced it: a node drain, an eviction or a manual delete. It is a new pod, not a restarted container, since its age is 25 minutes. This is the risk of the old setup: any pod can pick up a half-finished change at any time.',
    },
    {
      q: 'What does <code>immutable: true</code> on a ConfigMap give you?',
      a: 'The API server refuses any change to its data, so nobody can create this mixed state. A change then needs a ConfigMap with a new name, which fits the hash approach.',
    },
  ],
  lessons: ['configmaps-secrets', 'rolling-updates'],
  sources: [
    { label: 'ConfigMaps', href: 'https://kubernetes.io/docs/concepts/configuration/configmap/' },
    {
      label: 'Managing Kubernetes objects with Kustomize',
      href: 'https://kubernetes.io/docs/tasks/manage-kubernetes-objects/kustomization/',
    },
    {
      label: 'kubectl rollout restart',
      href: 'https://kubernetes.io/docs/reference/kubectl/generated/kubectl_rollout/kubectl_rollout_restart/',
    },
  ],
};
