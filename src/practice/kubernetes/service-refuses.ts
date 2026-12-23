import type { Situation } from '../types';

export const serviceRefuses: Situation = {
  slug: 'service-refuses',
  title: 'Every pod is healthy, and nobody can reach them',
  topic: 'Services',
  level: 'Mid',
  minutes: 5,
  summary: 'After a tidy-up of the manifests, checkout cannot connect to payments, whose pods are all fine.',
  prompt: `<p>This morning we tidied up our manifests. It was cosmetic: same image, same settings. The payments Deployment had to be deleted and created again. Its 3 pods are running and ready, with no restarts and nothing in their logs. But checkout gets "connection refused" on every call to <code>http://payments</code>.</p><p>Where do you look, and what is wrong?</p>`,
  evidence: [
    {
      label: 'From checkout, and from the cluster',
      text: `checkout: connect ECONNREFUSED 10.96.51.8:80

$ kubectl get service payments -o wide
NAME       TYPE        CLUSTER-IP   EXTERNAL-IP   PORT(S)   AGE    SELECTOR
payments   ClusterIP   10.96.51.8   <none>        80/TCP    211d   app=payments

$ kubectl get endpointslices -l kubernetes.io/service-name=payments
NAME             ADDRESSTYPE   PORTS     ENDPOINTS   AGE
payments-x7p2v   IPv4          <unset>   <unset>     211d

$ kubectl get pods -L app,app.kubernetes.io/name     # some columns left out
NAME                        READY   STATUS    AGE   APP   NAME
payments-6d9f7c5b48-2hxkq   1/1     Running   48m         payments
payments-6d9f7c5b48-j9wzn   1/1     Running   48m         payments
payments-6d9f7c5b48-tv4lm   1/1     Running   48m         payments`,
    },
  ],
  hint: 'Follow the path one step at a time: the name, the address, then the list of pods behind it.',
  covers: [
    'DNS works: the name became 10.96.51.8, so the fault is after it',
    'The EndpointSlice is empty: the Service has no pod to send to',
    'The selector asks for <code>app=payments</code>; the new pods only carry <code>app.kubernetes.io/name=payments</code>',
    'Now: point the selector at the label the pods have',
    'For good: change labels in two steps, and alert on Services with no ready endpoints',
  ],
  answer: `<p>I follow the request. The name resolved to 10.96.51.8, so DNS is fine. That is the Service's virtual address, and behind it should be a list of pod addresses, kept in an <em>EndpointSlice</em>. That list is empty. With no pod to choose, the node refuses the connection, although the pods are healthy.</p><p>The list is filled by the Service's <em>selector</em>, a label query. It asks for <code>app=payments</code>. The tidy-up moved the pods to the label <code>app.kubernetes.io/name</code>, and the <code>app</code> column is empty. So the selector matches nothing. Kubernetes reports no error, because a Service without pods is valid.</p><p>To repair it now, I set the selector to the new label. The addresses appear within seconds, and nothing restarts. Then I put the same change in the manifest, or the next deploy undoes it.</p><p>Next time I would do it in steps: pods with both labels first, then the selector, then remove the old label. That takes more deploys, but there is always a match. I would also alert when a Service has no ready endpoints, and add one request through the Service to the deploy check.</p>`,
  proof: {
    intro: 'Run the query the Service runs, then correct it.',
    code: `kubectl get pods -l app=payments
# No resources found in default namespace.

# replaces the whole selector
kubectl set selector service payments app.kubernetes.io/name=payments

kubectl get endpointslices -l kubernetes.io/service-name=payments
# three addresses are listed`,
  },
  weak: {
    says: '"I would restart the payments pods," or "It must be DNS."',
    why: 'New pods come from the same template with the same labels, so they do not match either. And the error shows an IP address, so the name had already been resolved.',
  },
  followUps: [
    {
      q: 'The list has addresses, but connections are still refused. What now?',
      a: 'I would compare ports. The Service sends to its <code>targetPort</code>, and the app may listen on another one, or only on <code>127.0.0.1</code>. Calling a pod IP directly from another pod shows which.',
    },
    {
      q: 'What would it look like if the pods failed their readiness probe?',
      a: 'The addresses would be in the EndpointSlice with <code>ready: false</code>, and the pods would show <code>0/1</code>. An empty list with <code>1/1</code> pods points at the selector.',
    },
    {
      q: 'Why did the Deployment have to be deleted and created again?',
      a: 'The label selector of a Deployment cannot be changed after it is created. Changing the label it matches on means a new Deployment. The selector of a Service can be edited at any time.',
    },
  ],
  lessons: ['services', 'cluster-dns', 'deployments'],
  sources: [
    { label: 'Debug Services', href: 'https://kubernetes.io/docs/tasks/debug/debug-application/debug-service/' },
    {
      label: 'EndpointSlices',
      href: 'https://kubernetes.io/docs/concepts/services-networking/endpoint-slices/',
    },
    {
      label: 'Deployments: label selector updates',
      href: 'https://kubernetes.io/docs/concepts/workloads/controllers/deployment/#label-selector-updates',
    },
  ],
};
