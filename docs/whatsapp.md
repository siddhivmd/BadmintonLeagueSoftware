# WhatsApp notifications

ShuttleX sends WhatsApp messages only through Meta's official **WhatsApp Cloud API**. No unofficial libraries, no WhatsApp Web automation.

## What is sent

| Event | Template name | Body text (create exactly this in Meta) |
|---|---|---|
| A player is sold to a team | `shuttlex_player_sold` | `{{1}} has joined {{2}} for {{3}}. Purse left: {{4}}.` |
| A registration payment is recorded | `shuttlex_payment_received` | `Registration payment of {{1}} received for {{2}}. Paid so far: {{3}}. Still due: {{4}}.` |
| Admin clicks "Send reminder to owners" | `shuttlex_auction_reminder` | `Reminder for {{1}}: {{2}} starts {{3}} at {{4}}.` |

Messages go to an owner only if **they opted in** (owner profile → "Send me WhatsApp updates", or the admin ticks it after the owner agreed) and their mobile number is valid. Indian numbers can be written as `98765 43210`, `+91 98765 43210`, etc.; other countries need a `+` and country code.

## Test mode (default)

`WHATSAPP_MODE=test`: every message is recorded on the **WhatsApp** page (admin) with status "Test only" and is never sent. Nothing else is needed.

## Going live

1. In Meta Business Manager, create a WhatsApp Business app and add a phone number.
2. In WhatsApp Manager, create the three templates above (category: Utility, language: English `en`) and wait for approval.
3. Create a System User access token with `whatsapp_business_messaging` permission.
4. Set on the server (never commit them):
   ```
   WHATSAPP_MODE=live
   WHATSAPP_ACCESS_TOKEN=...          # system user token
   WHATSAPP_PHONE_NUMBER_ID=...       # from the app's WhatsApp > API setup page
   WHATSAPP_APP_SECRET=...            # App settings > Basic > App secret
   WHATSAPP_VERIFY_TOKEN=...          # any random string, 16+ characters
   WHATSAPP_API_VERSION=v23.0         # optional
   ```
5. Webhook (delivery and read receipts): in the app's WhatsApp > Configuration set
   - Callback URL: `https://<your domain>/api/v1/webhooks/whatsapp`
   - Verify token: the same `WHATSAPP_VERIFY_TOKEN`
   - Subscribe to the `messages` field.
   Every webhook call is checked against `X-Hub-Signature-256` (HMAC of the body with the app secret); unsigned calls are refused.

## How sending works

- The message is written to the `whatsapp_messages` table in the **same transaction** as the sale or payment, so a cancelled action never sends anything.
- A background sender in each API instance picks up waiting messages every 3 seconds. Claiming uses `FOR UPDATE SKIP LOCKED`, so several instances never send the same message twice.
- Rate limits, server errors and network errors are retried (30 s, 1 min, 2 min, 4 min); other errors (for example an unapproved template) fail at once. Admins can retry a failed message.
- The log is admin-only, keeps every row (the app cannot delete them) and shows only the last 4 digits of numbers.
