import type { Situation } from '../types';

export const noNewPods: Situation = {
  slug: 'no-new-pods',
  title: 'Since last night the cluster creates no pods at all',
  topic: 'Admission',
  level: 'Senior',
  minutes: 7,
  summary: 'Running pods are fine, but whatever is deleted, moved or scaled up never comes back.',
  prompt: `<p>Last night we replaced two nodes. This morning several Deployments are short of pods, and nothing we do creates new ones: scaling, restarting, a fresh deploy. There are no <code>Pending</code> pods; the missing pods do not exist. The nodes are ready and have plenty of room.</p><p>What stops the cluster, and how do you get out of it?</p>`,
  evidence: [
    {
      label: 'Two of the Deployments, and an event',
      text: `$ kubectl get deployments -A        # the ones that are not complete
NAMESPACE   NAME             READY   UP-TO-DATE   AVAILABLE   AGE
policy      policy-webhook   0/2     0            0           140d
shop        checkout         2/6     2            2           301d

$ kubectl -n shop describe replicaset checkout-7d4b9c6f85
Warning  FailedCreate  10m (x45 over 8h)  replicaset-controller
  Error creating: Internal error occurred: failed calling webhook
  "pods.policy.example.com": failed to call webhook:
  Post "https://policy-webhook.policy.svc:443/validate?timeout=10s":
  dial tcp 10.96.88.14:443: connect: connection refused`,
    },
    {
      label: 'ValidatingWebhookConfiguration policy, shortened',
      text: `webhooks:
- name: pods.policy.example.com
  clientConfig: { service: { name: policy-webhook, namespace: policy } }
  rules: [{ operations: [CREATE], resources: [pods], ... }]
  namespaceSelector: {}      # every namespace
  failurePolicy: Fail
  timeoutSeconds: 10`,
    },
  ],
  hint: 'Who has to answer before a pod may be created? Look at where that program runs.',
  covers: [
    'The API server asks the webhook before it stores any new pod, and the webhook is down',
    '<code>failurePolicy: Fail</code> turns no answer into no',
    'It is a deadlock: the webhook’s own pods need approval from the webhook',
    'Now: set the policy to <code>Ignore</code> for a short time, let the webhook start, set it back',
    'For good: exclude its own namespace and <code>kube-system</code>, 2 replicas on 2 nodes, a budget',
  ],
  answer: `<p>The missing pods are refused before they exist. An <em>admission webhook</em> is a program that the API server asks before it stores an object. Ours checks every new pod. The event says the call to it fails with "connection refused", and <code>failurePolicy: Fail</code> means that no answer counts as a refusal.</p><p>And the webhook cannot come back. Its Deployment has 0 of 2 pods, and new ones need the approval of the webhook itself. Probably both pods ran on the replaced nodes. Pods that already run are not checked again, so the site stayed up and nobody noticed.</p><p>To get out, I set <code>failurePolicy</code> to <code>Ignore</code>. That works, because webhook configurations are not sent to webhooks. The webhook's pods start, then the others follow. As soon as it is ready, I set <code>Fail</code> again, and I check the pods created in between, because nobody checked them.</p><p>For good, the webhook must not guard itself: I exclude its namespace and <code>kube-system</code>. It gets two replicas on different nodes and a disruption budget, and an alert when it does not answer.</p><p>The real decision is <code>Fail</code> or <code>Ignore</code>. For a security rule I keep <code>Fail</code> and accept that the webhook is as critical as the API server. For a naming rule, <code>Ignore</code> is enough.</p>`,
  proof: {
    intro: 'Open the door, let the webhook start, and close it again.',
    code: `# from here on new pods are NOT checked; keep this short
kubectl patch validatingwebhookconfiguration policy --type=json \\
  -p '[{"op":"replace","path":"/webhooks/0/failurePolicy","value":"Ignore"}]'

kubectl -n policy rollout restart deployment/policy-webhook
kubectl -n policy rollout status deployment/policy-webhook

# close it again, and never ask about its own namespace or kube-system
kubectl patch validatingwebhookconfiguration policy --type=json -p '[
  {"op":"replace","path":"/webhooks/0/failurePolicy","value":"Fail"},
  {"op":"add","path":"/webhooks/0/namespaceSelector","value":
    {"matchExpressions":[{"key":"kubernetes.io/metadata.name",
     "operator":"NotIn","values":["policy","kube-system"]}]}}]'`,
  },
  weak: {
    says: '"The scheduler must be broken," or "I would replace the nodes again."',
    why: 'The scheduler only sees pods that exist, and these do not. Replacing nodes makes it worse: the pods they lose cannot be created again, so the outage grows.',
  },
  followUps: [
    {
      q: 'You opened the door, and checkout still has 2 of 6 pods. What are you waiting for?',
      a: 'The controller that creates pods waits longer after each failure, up to 1,000 seconds, so almost 17 minutes. Any change to the ReplicaSet makes it look again at once, for example scaling the Deployment to 7 and back.',
    },
    {
      q: 'Is there a way to have such rules without a webhook?',
      a: 'Often. A <code>ValidatingAdmissionPolicy</code>, stable since Kubernetes 1.30, holds the rule as an expression that the API server checks itself, so there is no program that can be down. A webhook is still needed when the check must ask another system.',
    },
    {
      q: 'What happens when the webhook is not down but slow?',
      a: 'Every new pod waits for it, up to the timeout, 10 seconds by default, and then <code>failurePolicy</code> decides. I would set a timeout of a second or two and watch how long the calls take.',
    },
  ],
  lessons: ['api-server', 'controllers', 'drain-pdb'],
  sources: [
    {
      label: 'Dynamic admission control',
      href: 'https://kubernetes.io/docs/reference/access-authn-authz/extensible-admission-controllers/',
    },
    {
      label: 'Admission webhook good practices',
      href: 'https://kubernetes.io/docs/concepts/cluster-administration/admission-webhooks-good-practices/',
    },
    {
      label: 'Validating admission policy',
      href: 'https://kubernetes.io/docs/reference/access-authn-authz/validating-admission-policy/',
    },
  ],
};
