# Secret Santa, Sorted

Draw names for a Christmas gift exchange with friends in different cities.
Set a budget, send one invite link, keep couples from drawing each other, and
let everyone tear open a private envelope that shows only the person they're
buying for. Then ask your person questions without giving yourself away,
track the gift until it arrives, and reveal every Santa on the day.

Built for **Winter Hacks 2026** (WeMakeDevs × AWS Builder Center). Runs on
**AWS Lambda, Amazon API Gateway, Amazon DynamoDB and Amazon Bedrock**, defined
in one **AWS SAM** template.

- **Live app:** https://0wdn9vf451.execute-api.ap-south-1.amazonaws.com/
- **Demo video:** https://youtu.be/DR5q1cGGPyM

![The start page at night: string lights, a moon, and snow settling on the headline](docs/screenshots/start-page.jpg)

## Who it's for

College friends who've scattered after graduation: one in Pune, two in
Bengaluru, a few still in Delhi. Every December someone volunteers to run
Secret Santa over WhatsApp and hits the same problems:

- Someone has to know the whole draw, so it isn't secret for the organizer.
- Couples and siblings draw each other.
- Wishlists and addresses get posted in the group chat for everyone to see.
- One person drops out after the draw, and the only fix is to redraw everyone.

## What it does

| | |
|---|---|
| **One invite link** | Friends join from any city with their name, city, wishlist and an optional delivery note. |
| **Private envelopes** | Each person gets their own link. Tearing open the envelope shows who they're buying for, that person's wishlist, and a courier deadline if they live in another city. |
| **The organizer can't peek** | The organizer page manages the group but never receives the draw from the API. Nobody sees who drew whom except each Santa. |
| **Keep people apart** | Rules stop couples, siblings or flatmates from drawing each other. Impossible rules are refused with a reason a person can act on. |
| **Dropouts without spoilers** | If someone leaves after the draw, the person who drew them gets a new name and at most one other envelope changes. Everyone else keeps theirs, and nobody is told whose changed. |
| **Late joiners** | Someone who joins after the draw is slotted in by changing exactly one other envelope. |
| **Ask without giving yourself away** | Santas can ask the person they drew a question ("what size do you wear?"), and that person can reply to "Your Santa" without knowing who it is. Only the two people in a conversation can read it. |
| **Gift ideas from Amazon Bedrock** | Stuck? Amazon Nova on Amazon Bedrock suggests five specific ideas under the budget, from the wishlist, the city and anything the Santa knows about the person. Names and delivery notes are never sent. |
| **Guess your Santa** | Before the reveal, anyone can lock in a guess at who drew them. At the reveal each person learns whether they were right, and the group sees how many guessed correctly. |
| **Gift tracking** | Mark your gift sent, with an optional courier and tracking number; your person taps "It arrived". The organizer sees only totals ("3 of 5 gifts sent, 1 arrived"), so an organizer who's also playing can't work out their own Santa. |
| **The reveal** | On swap day the organizer reveals the Santas. Everyone sees who drew them, whether their guess was right, and the whole loop of who gave to whom, and the group closes. |
| **Santa Wrapped** | After the reveal, each person gets a picture card of their year: who their Santa was, who they gave to, whether their guess landed, and how many gifts arrived. Share it straight to WhatsApp or Instagram, or save it. |
| **Do it again next year** | One click after the reveal starts next year's group with the same budget and the swap day a year on. The draw remembers this year's pairs, so nobody gets the same person twice in a row. |
| **Sleigh bells** | Tearing open an envelope plays a short jingle, made in the browser with Web Audio. The bell at the top mutes it. |
| **Reminders** | Add the swap day and a "post your gift by" date to your own calendar, and send your private link to yourself on WhatsApp or email so it's never lost. |
| **A winter night** | Snow falls and settles where real snow could: on boxes, buttons, lines and the flat tops of big letters. Sweep through it with the pointer or tap to knock it loose. Turned off for anyone who prefers reduced motion. |

| Envelope opened | Someone dropped out |
|---|---|
| ![An opened envelope for Kabir in Mumbai, with his wishlist, delivery note and a courier-by date](docs/screenshots/envelope-opened.jpg) | ![The remove dialog explaining that only one or two envelopes change and nobody is told whose](docs/screenshots/remove-dialog.jpg) |

| Questions | Gift tracking |
|---|---|
| ![Asha asks Rohan a question and Rohan replies to "mystery Santa"](docs/screenshots/questions.jpg) | ![The gifts panel: mark your gift sent, and "Your Santa sent it with Delhivery" with an "It arrived" button](docs/screenshots/gift-tracking.jpg) |

| The organizer's view | The reveal |
|---|---|
| ![Opened and gift progress as totals only, with Reveal the Santas and Redraw buttons](docs/screenshots/organizer-page.jpg) | ![Your Santa was Kabir, and the full loop of who gave to whom](docs/screenshots/reveal.jpg) |

## The hard part: a valid draw, then changing as little as possible

The brief asks for "a valid draw when some pairs are off-limits, then handling
a late dropout without revealing the assignments". All of that logic lives in
[`app/lib/draw.mjs`](app/lib/draw.mjs) as pure functions with no AWS or I/O,
so it is fully unit-tested.

**1. Drawing names.** A draw is a permutation where nobody gets themselves and
no rule is broken.

- First it tries to put everyone in **one loop** (A → B → C → … → A), so no
  two people simply swap gifts. This is a randomised depth-first search for a
  Hamiltonian cycle, choosing the most constrained person first (Warnsdorff's
  rule), capped by a step budget and a 250 ms time limit.
- If the rules make one loop hard to find, it falls back to **bipartite
  matching** (Kuhn's augmenting paths): givers on one side, receivers on the
  other, an edge wherever giving is allowed. Matching always finds a valid draw
  if one exists. The test suite checks this exhaustively against brute force on
  hundreds of random small groups.
- If no draw exists, the failed matching search is itself the proof (Hall's
  theorem): it names a group of people whose allowed recipients are fewer than
  the group. So instead of "something went wrong", the organizer sees:
  *"Between them, Asha, Kabir and Meera could only draw Rohan and Zoya, so
  someone would be left without a name."*

**2. Someone drops out.** The goal is the smallest change, so nobody learns
anything and most people keep the gift they've already planned.

- **Handoff (1 change):** the dropout's Santa takes over the dropout's
  recipient.
- **Swap (2 changes):** if that breaks a rule (or the Santa would draw
  themselves), swap recipients with one other Santa.
- **Redraw:** only if no local fix exists. With fewer than 3 people left, the
  draw is cancelled.

People whose envelope changed see "Your draw changed" and open it again.
Everyone else sees nothing new.

**3. Someone joins late.** Splice them into the loop: X → Y becomes
X → New → Y. Only X's envelope changes.

**4. A rule is added after the draw.** Only Santas who break the new rule are
fixed, each by one swap.

On a laptop, a 150-person group with 75 couples and 300 extra rules draws in
about 6 ms.

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>static web app] -->|HTTPS| G[Amazon API Gateway<br/>HTTP API, throttled]
  G --> L[AWS Lambda<br/>Node.js 22, arm64]
  L -->|GetItem / Query / TransactWriteItems| D[(Amazon DynamoDB<br/>on-demand, TTL)]
  L -->|Converse| R[Amazon Bedrock<br/>Amazon Nova Lite]
```

- **One Lambda serves the app and the API.** `GET /` returns the web app;
  `/api/*` is the JSON API. One `sam deploy` gives you one URL.
- **DynamoDB, single table.** `pk = GROUP#<id>`, `sk = META` holds the group,
  rules, draw and reveal; `sk = P#<id>` holds each person and their gift
  status; `sk = MSG#<giver>#<recipient>#<time>` holds each question and reply,
  read back with one `Query` per conversation. Draws, dropouts and joins
  are written with `TransactWriteItems` and optimistic locking on a version
  number, so two organizer clicks can never corrupt the draw. Wishlist saves
  use a conditional update so a removed person can't reappear.
- **Amazon Bedrock for gift ideas.** The Lambda calls the Bedrock Converse
  API with Amazon Nova Lite through the APAC cross-region inference profile
  (`GiftIdeasModel` in the template; leave it empty to turn AI ideas off).
  The prompt holds only the wishlist, city, budget and the Santa's hint, and
  treats them as information, never instructions. Each Santa gets eight
  rounds, and the last ideas are saved on their DynamoDB item. If Bedrock is
  unavailable, ideas come from the wishlist and the page says so.
- **TTL.** Groups and their people delete themselves 45 days after the gift
  exchange.
- **No dependencies.** The Lambda uses the AWS SDK v3 that ships with the
  Node.js runtime. The frontend is plain HTML, CSS and JavaScript.

## Privacy by design

- The organizer API response contains no assignments at all (a test asserts it).
- The organizer can't probe the draw either. Adding "keep A and B apart" after
  the draw gets the same response whether or not A had drawn B, and removing a
  dropout never says whether one or two envelopes changed.
- Each private link is `<group>.<person>.<secret>` with a 192-bit random secret.
  Only a SHA-256 hash is stored, compared in constant time.
- Links live in the URL fragment (`#/me/...`), which browsers never send to the
  server, so tokens never appear in API Gateway or Lambda logs.
- Wishlists and delivery notes are returned only to the one person who drew you.
- Questions are stored against the giver and recipient pair and returned only
  to those two. The recipient's side never includes the Santa's name, and the
  organizer API has no way to read them.
- Gift ideas send Amazon Bedrock only the wishlist, city, budget and the
  Santa's own hint: never anyone's name or delivery note (a test asserts it).
- A guess at your Santa is shown to nobody, not even the organizer, until
  the reveal.
- Gift status reaches the organizer as totals only. Showing who has sent a gift
  would let an organizer who also plays narrow down their own Santa.
- Strict Content Security Policy, `no-referrer`, and all user text is escaped.

## Run it locally (no AWS account needed)

Requires Node.js 20 or newer. There is nothing to install.

```bash
npm run dev     # http://localhost:3000, data kept in .data/local-db.json
npm test        # 47 tests: draw engine, API, privacy, questions, gifts, ideas, guesses, reveal, next year
```

The local server converts each request into the same API Gateway (payload v2)
event Lambda receives and calls the real handler, so what you test locally is
what runs on AWS.

## Deploy to AWS

The stack is a DynamoDB table, a Lambda function and an HTTP API. It fits in
the AWS Free Tier for a friends-sized gift exchange.

### Option A: AWS CloudShell (nothing to install)

1. Push this repo to GitHub.
2. Sign in to the AWS Console, pick a region (for example `ap-south-1`,
   Mumbai) and open **CloudShell** from the top bar. It already has the AWS
   CLI and SAM CLI.
3. Run:

   ```bash
   git clone https://github.com/Anantam-Singh/WinterHacks.git
   cd WinterHacks
   sam deploy --guided
   ```

   Name the stack `secret-santa-sorted` and accept the other defaults. When
   SAM warns that *SantaFunction has no authentication*, answer **y**: the app
   checks its own private links. (If `sam deploy` complains about the build,
   run `sam build` first, then `sam deploy --guided` again.)
4. Open the **AppUrl** printed under *Outputs*.

### Option B: your own machine

Install the [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html)
and configure credentials (`aws configure`), then:

```bash
sam deploy --guided     # first time; later deploys: sam deploy
```

`sam build` is optional because the function has no dependencies.

To remove everything later: `sam delete`.

### Option C: AWS Console only (no CLI, no CloudShell)

Brand-new AWS accounts can't open CloudShell until account verification
finishes, which can take a day or two. CloudFormation works straight away, and
it runs the same SAM template:

1. Zip the contents of `app/`, with `handler.mjs` at the root of the zip:

   ```bash
   python -c "import shutil; shutil.make_archive('dist/app', 'zip', 'app')"
   ```

2. In the S3 console, create a bucket (default settings, public access stays
   blocked) and upload `dist/app.zip` to it.
3. Copy `template.yaml` and change `CodeUri: app/` to
   `CodeUri: s3://<your-bucket>/app.zip`.
4. In the CloudFormation console, choose **Create stack**, then **With new
   resources**. Upload the edited template, name the stack
   `secret-santa-sorted`, and on the options page tick the three
   acknowledgements (IAM resources and `CAPABILITY_AUTO_EXPAND`, needed because
   SAM creates the function's role). Submit.
5. When the stack shows `CREATE_COMPLETE`, open the **AppUrl** on the
   *Outputs* tab.

To update the code later, upload a new zip under a new name (for example
`app-2.zip`), point `CodeUri` at it, and use **Update stack** with the edited
template. To remove everything, delete the stack, then empty and delete the
bucket.

## API

All requests and responses are JSON. Person and organizer endpoints take
`Authorization: Bearer <token>`.

| Method and path | Who | What |
|---|---|---|
| `POST /api/groups` | anyone | Create a group. Returns the organizer token and invite code. |
| `GET /api/groups/:id/invite?code=` | invite link | Group name, budget, date and head count. |
| `POST /api/groups/:id/join` | invite link | Join. Returns your private token. Joining after the draw splices you in. |
| `GET /api/me` | person | Your group and wishlist; after the draw, your one recipient, both question threads and gift status; after the reveal, your Santa. |
| `PUT /api/me` | person | Update your city, wishlist or delivery note. |
| `POST /api/me/opened` | person | Mark your envelope as opened. |
| `POST /api/me/messages` | person | `{"to": "recipient" or "santa", "text"}`. Ask the person you drew, or reply to your Santa. |
| `PUT /api/me/gift` | person | Mark your gift sent, with an optional `courier` and `tracking`. `{"sent": false}` undoes it. |
| `POST /api/me/ideas` | person | `{"hint"}` optional. Gift ideas for the person you drew, from Amazon Bedrock. Eight rounds per Santa. |
| `PUT /api/me/guess` | person | `{"name"}`. Lock in a guess at who your Santa is, before the reveal. |
| `PUT /api/me/arrived` | person | Say the gift from your Santa arrived. `{"arrived": false}` undoes it. |
| `GET /api/admin` | organizer | People, rules, who has opened their envelope, gift totals. Never the draw before the reveal. |
| `POST /api/admin/rules` | organizer | Keep two people apart. Refused with a reason if impossible. |
| `POST /api/admin/rules/delete` | organizer | Remove a rule. |
| `POST /api/admin/draw` | organizer | Draw names (`{"redraw": true}` to redraw everyone). |
| `POST /api/admin/reveal` | organizer | Reveal every Santa to the group and close it. |
| `POST /api/admin/next` | organizer | After the reveal, start next year's group. Its draw avoids this year's pairs. |
| `POST /api/admin/people/:id/remove` | organizer | Remove a dropout with the smallest possible change. |

## Project layout

```
app/                    the Lambda function (CodeUri in template.yaml)
  handler.mjs           API Gateway entry point
  lib/draw.mjs          draw engine: loop search, matching, minimal repairs
  lib/api.mjs           routes, validation, privacy rules
  lib/ideas.mjs         gift ideas from Amazon Bedrock, with a wishlist fallback
  lib/store-*.mjs       DynamoDB store and an in-memory store with one interface
  lib/tokens.mjs        private links: random secrets, hashed at rest
  lib/static.mjs        serves the web app with security headers
  public/               the web app: plain HTML, CSS and JavaScript
    snow.js             snow that settles on the page and can be pushed around
    holiday.js          string lights, stars, the moon and the pines
    wrapped.js          the Santa Wrapped card, drawn on a canvas
    sound.js            sleigh bells with Web Audio, and the mute button
local/server.mjs        local dev server that calls the real Lambda handler
test/                   node:test suites
template.yaml           AWS SAM template
```

## Built with

- AWS Lambda, Amazon API Gateway (HTTP API), Amazon DynamoDB, Amazon Bedrock
  (Amazon Nova Lite), AWS SAM CLI
- Node.js 22, no npm dependencies
- Fonts: [Big Shoulders Display](https://fonts.google.com/specimen/Big+Shoulders+Display)
  and [Atkinson Hyperlegible](https://fonts.google.com/specimen/Atkinson+Hyperlegible),
  both under the SIL Open Font License, loaded from Google Fonts

## License

MIT. See [LICENSE](LICENSE).

## Team OutLiers

- **Ayush Soni** (Team Lead)
- **Anantam Singh**
- **Prakhar Agnihotri**
- **Mohit Sharma**
