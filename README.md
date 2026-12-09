# Corridors & Connections - Alumni Reunion registration (Netlify edition)

The Knowledge Habitat School - 28 December 2026.

## How it works (the short version)

1. Alumni fill in their details, pay using the school's payment QR, and upload the payment screenshot.
2. The page reads the screenshot and fills in the UPI ID, UTR (12-digit reference), Transaction ID and date. **Everything can be edited.** A warning tells them to check the details, and they must tick a box. If the details are wrong, the ticket is cancelled.
3. **No ticket is sent yet.** They see "Registration received". Every registration is saved on Netlify and copied live into your Google Sheet.
4. You check the payments (the screenshot and your HDFC statement). In the admin page you tick the boxes and press **Verify and email tickets to selected**. Each person gets a welcome email with the ticket inside the email and the PDF attached.

## Test it on your computer first

1. Install Node.js (the LTS version) from nodejs.org.
2. Open Terminal in this folder and run: `npm install`
3. Copy `.env.example` to `.env` and set `ADMIN_PASSWORD` to your own password.
4. Run: `npx netlify dev`
5. Open http://localhost:8888 (page) and http://localhost:8888/admin (admin; user name can be anything).

Without an email server, emails are saved and you can read them at `/admin/outbox`.

**If the page shows 404 or "address already in use":** stop every old server with `pkill -f netlify`, then run `git init` once in this folder (so Netlify treats it as its own project), then `npx netlify dev --offline`.
If it asks about moving your login to the keychain, answer `n`.

## Put it on Netlify (free plan is enough)

1. Create a free account at github.com and make a new **private** repository. Upload this whole folder to it (do not upload `node_modules` or `.env`; the included `.gitignore` handles that if you use git).
2. At app.netlify.com choose **Add new site > Import an existing project**, pick the repository. Leave build settings as they are (`netlify.toml` has them) and deploy.
3. In **Site configuration > Environment variables** add:

| Name | Value |
|---|---|
| `ADMIN_PASSWORD` | your own strong password (required) |
| `EVENT_FEE` | `699` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | from your email provider (see below) |
| `SHEETS_WEBHOOK_URL`, `SHEETS_SECRET` | from the Google Sheet step below |
| `ANTHROPIC_API_KEY` | optional, for even better screenshot reading |
| `REGISTRATION_CLOSES` | optional, e.g. `2026-12-27T23:59:00+05:30` |
| `MAX_TICKETS` | optional |
| `SEND_RECEIPT_EMAIL` | `true` (short "we received your registration" email, no ticket) or `false` |

4. Trigger a redeploy after adding variables (Deploys > Trigger deploy). Open `your-site.netlify.app/admin`.

**Email provider:** Brevo (free, about 300 emails a day) or a Gmail / Google Workspace account with an App Password both work. Use the SMTP details they give you. For Brevo, SMTP_HOST is `smtp-relay.brevo.com`, port 587.

## Google Sheet (live copy of all registrations)

1. Create a new Google Sheet. Open **Extensions > Apps Script**.
2. Delete the sample code and paste everything from `google-sheet/Code.gs`. Save.
3. Open **Project Settings (gear) > Script properties > Add script property**: name `SECRET`, value = a long random password you make up.
4. Click **Deploy > New deployment > type: Web app**. Execute as: **Me**. Who has access: **Anyone**. Deploy and allow the permissions. Copy the **Web app URL**.
5. In Netlify add `SHEETS_WEBHOOK_URL` = that URL, and `SHEETS_SECRET` = the same secret. Redeploy.
6. In admin press **Re-send all to Google Sheet** once to test. A "Registrations" tab appears with one row per ticket; status cells are coloured.

The Sheet is a live **copy**. The safe record lives in Netlify (admin > Backup downloads everything any time). If the Sheet is ever down, registrations still work; press "Re-send all" later to catch up.
If you later want a proper database (Supabase), only `netlify/functions/lib/store.mjs` needs replacing.

## Closing and opening registration

In the admin page, the **Registration** panel has a **Close registration** button and a box for your message (for example "Registrations are now closed. Thank you!"). Visitors then see your message instead of the form. People who already registered are not affected. Press **Open registration** to reopen. Registration stays open after the early-bird date (13 Dec) at the same fee until you close it.

## Changing the payment QR

Replace `public/assets/payment-qr.png` with the new QR image (same file name), then redeploy. Visitors' browsers can keep the old image for up to a week, so for a later change use a new file name and update `public/index.html`.

## Verifying payments (your daily routine)

- Admin shows each registration, the screenshot, UTR and Transaction ID.
- Easiest: download the HDFC statement (CSV/text) and use **Match now**. Matching UTR and amount marks them Verified. Nothing is emailed yet.
- Tick the boxes (or the top box for all) and press **Verify and email tickets to selected**. Use the filter "Verified, ticket not emailed yet" to find the rest.
- Wrong details? Press **Reject**. They get no ticket, and the UTR becomes free again.
- At the gate, scan the ticket QR. Gate staff sign in to admin and press **Check in**. Already used tickets show "Already checked in".

## Honest limits

- A screenshot can be faked. The bank statement match is the real proof; that is why tickets are held until you check.
- Each UTR can be used only once, so the same payment cannot be reused.
- Netlify free plan: about 125,000 function calls a month and 100 GB bandwidth; far more than a school reunion needs.
- Screenshot reading is best-effort; people can always correct the fields.
- Email delivery depends on your email provider; check spam folders. Tickets can be re-sent from admin.

## Other free hosts (if not Netlify)

Vercel (Hobby) and Cloudflare Pages work similarly but this package is written for Netlify. The older **Express edition** (Node server) runs on any server, e.g. Render's free plan, but free plans there sleep and lose saved files, so Netlify is the better free choice.
