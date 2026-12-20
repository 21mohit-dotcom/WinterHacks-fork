# Demo video script (aim for 2:45, hard limit 3:00)

The rules: upload to YouTube as public or unlisted, keep it under three
minutes, and **show AWS in the video**. Naming AWS in the writeup alone does
not count, and there is no live demo, so the video is all the judges see.

## Before you record

1. Open the deployed app:
   https://0wdn9vf451.execute-api.ap-south-1.amazonaws.com/ (the stack
   `secret-santa-sorted` in Mumbai, `ap-south-1`).
2. Create a group called "Hostel B-wing, batch of 2027" with yourself as
   organizer.
3. Join as five friends, each in a **separate private window or browser
   profile** so each keeps its own private link: Asha (Delhi), Kabir (Mumbai),
   Meera (Pune), Rohan (Delhi), Zoya (Bengaluru). Give most of them a
   wishlist; give Kabir a delivery note.
4. Do a practice run of the draw and the dropout so you know which window to
   switch to. Then **start a fresh group for the real take**: revealing the
   Santas closes a group for good, so every retake needs a new one.
5. Keep these tabs ready: the organizer page, the friends' windows, and the
   AWS Console with CloudFormation, DynamoDB and Lambda open (Bedrock too, if
   you want to show the model).
6. Zoom the browser to 125% so text is readable on YouTube. Leave the start
   page open for a minute first so snow has piled up on the title and boxes.

## Script

The reveal goes last because it closes the group.

| Time | On screen | Say |
|---|---|---|
| 0:00–0:12 | Start page at night: snow falling and piled on the title and boxes. Sweep the pointer through a pile so it scatters | "Every December my friends run Secret Santa over WhatsApp. The organizer knows the whole draw, couples draw each other, and when someone drops out we redraw everyone. So I built Secret Santa, Sorted, on AWS." |
| 0:12–0:27 | Click **Tear it open**. Then the organizer page: budget, swap day, invite link, Share on WhatsApp | "The organizer sets a ₹500 budget and a swap day, and shares one invite link." |
| 0:27–0:40 | A friend's window: the join form, wishlist and delivery note | "Friends join from any city and add a wishlist and a delivery note. Only the person who draws them will ever see it." |
| 0:40–0:55 | Organizer page: keep Kabir and Meera apart. Then try a rule that makes the draw impossible and show the error | "Kabir and Meera are a couple, so they shouldn't draw each other. If the rules make a draw impossible, it tells me exactly who's boxed in." |
| 0:55–1:12 | Click **Draw names**. Organizer page shows only "0 of 5 opened". Switch to Asha's window and tear open her envelope; point at the courier-by date and **Add to calendar** | "I draw names, and even as organizer I can't see who got whom. Asha opens hers: one name, their wishlist, delivery note, and the date to courier by." |
| 1:12–1:35 | Organizer page: remove the person Asha drew. Read the dialog and the toast. Asha's window: refresh, "Your draw changed", open it again | "[Name] drops out after the draw. Instead of redrawing everyone, only the person who drew them gets a new name. Everyone else keeps their gift, and nobody learns who was affected." |
| 1:35–1:50 | Asha's window: **Gift ideas**, type a hint ("loves sketching, drinks chai") and click **Suggest gift ideas**. Five ideas appear with prices | "Stuck on what to get? Amazon Bedrock suggests ideas under the budget from their wishlist. It never sees anyone's name or address." |
| 1:50–2:02 | Asha's window: **Questions**, tap a suggested question and send it. Switch to her person's window: the question from "your Santa", type a reply; then **Guess your Santa**, pick a name, **Lock in my guess** | "She can ask without giving herself away, and her friend can lock in a guess at who their Santa is." |
| 2:02–2:10 | Asha's window: **Mark as sent**. Organizer page: "1 of 5 gifts sent" | "Gifts are tracked, and the organizer sees only totals." |
| 2:10–2:35 | AWS Console: CloudFormation stack resources (Lambda function, HTTP API, DynamoDB table). DynamoDB **Explore items**: a group's META item and a P# item with `tokenHash`. Lambda **Monitor** tab or CloudWatch logs | "It runs entirely on AWS from one SAM template. API Gateway gives it a URL, one Lambda function serves the app and the API, and DynamoDB stores each group, its questions and gift status, and Amazon Bedrock writes the gift ideas. Draws and dropouts are DynamoDB transactions, links are stored only as hashes, and groups delete themselves with TTL after Christmas." |
| 2:35–2:52 | Organizer page: **Reveal the Santas**, confirm. Switch to the window that guessed: "Your Santa was …", whether the guess was right, and a burst of snow | "On swap day the organizer reveals the Santas: everyone finds out who drew them, and who guessed right." |
| 2:52–2:58 | Scroll to the **Santa Wrapped** card | "Everyone gets a card to share, and next year's group is one click away. Secret Santa, Sorted: fair draws, private wishlists, and no spoilers. Thanks for watching." |

## Checklist before you upload

- The video shows the deployed URL (`...execute-api...amazonaws.com`) in the
  address bar at least once.
- The AWS Console section is on screen long enough to read.
- No real phone numbers or home addresses are visible: use made-up test data.
- YouTube visibility is public or unlisted, and the link opens in a
  signed-out browser.
