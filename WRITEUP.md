# Secret Santa, Sorted: Winter Hacks 2026 writeup

**Live app:** https://0wdn9vf451.execute-api.ap-south-1.amazonaws.com/
**Demo video:** https://youtu.be/DR5q1cGGPyM
**Repository:** https://github.com/Anantam-Singh/WinterHacks

## The problem

Friends who've scattered across cities still want a Christmas gift exchange,
and it usually runs over WhatsApp. That breaks in predictable ways: the
organizer knows the whole draw, couples draw each other, wishlists and home
addresses get posted to the whole group, and when one person drops out after
the draw, everyone has to start again.

## What it does

Secret Santa, Sorted runs the exchange from one invite link. Friends join from
any city with a wishlist and an optional delivery note. The organizer adds
rules ("Kabir and Meera are a couple, keep them apart") and draws names. Each
person then tears open a private envelope that shows only who they're buying
for, that person's wishlist and delivery note, and a courier deadline if they
live in another city. The organizer can run everything but can never see the
draw. Stuck Santas get gift ideas under the budget from Amazon Bedrock. Santas
can ask their person questions anonymously and mark the gift sent (the
recipient taps "It arrived"). Everyone can lock in a guess at who drew them,
and on swap day the organizer reveals every Santa and who guessed right. Each
person gets a Santa Wrapped card to share, and one click starts next year's
group, which won't repeat this year's pairs. It all sits on a winter night
where snow settles on the page and can be pushed around.

## The hard part

The brief: make a valid draw when some pairs are off-limits, then handle a late
dropout without revealing the assignments.

- **Valid draw.** A randomised search first tries to put everyone in one loop,
  so no two people just swap gifts. If the rules make that hard, bipartite
  matching (Kuhn's algorithm) finds a valid draw whenever one exists, which the
  tests check exhaustively against brute force.
- **Impossible rules, explained.** When no draw exists, the failed matching
  search names the exact group that's boxed in (Hall's theorem): "Between them,
  Asha, Kabir and Meera could only draw Rohan and Zoya."
- **Dropouts without spoilers.** The dropout's Santa takes over the dropout's
  recipient: one envelope changes. If a rule blocks that, one swap with another
  Santa fixes it: two envelopes change. Nobody else's envelope changes, and
  nobody is told who was affected. Late joiners are spliced into the loop by
  changing exactly one envelope.

## Where AWS fits

- **AWS Lambda** (Node.js 22, arm64) runs the web app and the JSON API from a
  single function.
- **Amazon API Gateway** (HTTP API) gives it a public HTTPS URL, with
  throttling.
- **Amazon DynamoDB** stores groups and people in one on-demand table. Draws,
  dropouts and joins are written with `TransactWriteItems` and optimistic
  locking, so simultaneous clicks can't corrupt a draw. A TTL deletes each
  group 45 days after the exchange.
- **Amazon Bedrock** writes gift ideas with Amazon Nova Lite through the
  Converse API. It sees only the wishlist, city, budget and the Santa's hint,
  never a name or delivery note, and each Santa gets eight rounds. If Bedrock
  can't answer, the app falls back to ideas from the wishlist, so the panel
  always works.
- **AWS SAM** defines the whole stack in one `template.yaml`. It deploys with
  `sam deploy`, or by uploading the template in the AWS CloudFormation console,
  which is how the live app was deployed.

Privacy is built into that stack: private links carry a 192-bit secret that is
stored only as a hash, links live in the URL fragment so they never reach
API Gateway or Lambda logs, and the organizer API never returns the draw.

## Try it

Open the live app, start a group, and open the invite link in a second browser
or a private window to join as a friend. To run it without AWS: `npm run dev`
(no dependencies) and `npm test` (47 tests).

## AI tools used

An AI coding assistant was used to help write the code, tests and documentation.

## What's next

Email or WhatsApp reminders through Amazon SES or SNS when names are drawn or
a question arrives, and the app in Hindi and other Indian languages.
