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
4. Keep these tabs ready: the organizer page, Asha's page, and the AWS Console
   with CloudFormation, DynamoDB and Lambda open.
5. Zoom the browser to 125% so text is readable on YouTube.

## Script

| Time | On screen | Say |
|---|---|---|
| 0:00–0:15 | Start page, sealed envelope | "Every December my friends run Secret Santa over WhatsApp. The organizer knows the whole draw, couples draw each other, and when someone drops out we redraw everyone. So I built Secret Santa, Sorted, on AWS." |
| 0:15–0:35 | Click **Tear it open** on the start page. Then the organizer page: invite link, Share on WhatsApp | "Everyone gets a private envelope with just one name in it. The organizer creates a group, sets a ₹500 budget and a swap day, and shares one invite link." |
| 0:35–0:55 | A friend's window: the join form, wishlist and delivery note | "Friends join from any city and add a wishlist and a delivery note. Only the person who draws them will ever see it." |
| 0:55–1:20 | Organizer page: keep Kabir and Meera apart. Then try a rule that makes the draw impossible and show the error | "Kabir and Meera are a couple, so they shouldn't draw each other. If I add rules that make a draw impossible, it doesn't just fail. It tells me exactly who's boxed in." |
| 1:20–1:45 | Click **Draw names**. Show the organizer page: no pairs, only "0 of 5 opened". Switch to Asha's window and tear open her envelope; point at the courier hint | "I draw names, and even as organizer I can't see who got whom. Asha opens hers: she's buying for [name] in [city], with their wishlist, delivery note, and a courier-by date." |
| 1:45–2:15 | Organizer page: remove the person Asha drew. Read the dialog. Show the toast saying the envelopes that needed a new name were updated privately. Switch to Asha's window and refresh: "Your draw changed", open it again | "Now the hard part. [Name] drops out after the draw. Instead of redrawing everyone, only the person who drew them gets a new name. That's Asha: she takes over the person [name] was buying for. Everyone else keeps their gift, and nobody else learns who was affected." |
| 2:15–2:45 | AWS Console: CloudFormation stack resources (Lambda function, HTTP API, DynamoDB table). DynamoDB **Explore items**: a group's META item and a P# item with `tokenHash`. Lambda **Monitor** tab or CloudWatch logs | "It runs entirely on AWS, deployed with one SAM command. API Gateway gives it a URL, one Lambda function serves the app and the API, and DynamoDB stores each group. Draws and dropouts are DynamoDB transactions, links are stored only as hashes, and groups delete themselves with TTL after Christmas." |
| 2:45–2:55 | Back to an opened envelope | "Secret Santa, Sorted: fair draws, private wishlists, and no spoilers when plans change. Thanks for watching." |

## Checklist before you upload

- The video shows the deployed URL (`...execute-api...amazonaws.com`) in the
  address bar at least once.
- The AWS Console section is on screen long enough to read.
- No real phone numbers or home addresses are visible: use made-up test data.
- YouTube visibility is public or unlisted, and the link opens in a
  signed-out browser.
