# WhatsApp File Tracker

Track files you send on WhatsApp — see exactly when they're sent, delivered, and read.

## What it does

Every time you send a file, you get a live timeline showing:
- when it left your phone (sent)
- when it landed on the other side (delivered)
- when they actually opened it (read)

Each step has the exact time it happened.

## Stack

- Node.js + Express (backend)
- WhatsApp Business Cloud API (Meta)
- WebSocket (real-time updates to the browser)
- Vanilla JS frontend (no frameworks)

## Getting started

Install dependencies:
```
cd server
npm install
```

Fill in your credentials in `server/.env`:
```
WHATSAPP_ACCESS_TOKEN=
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_BUSINESS_ACCOUNT_ID=
WEBHOOK_VERIFY_TOKEN=
```

Start the server:
```
npm start
```

Expose it so Meta can reach your webhook:
```
npx ngrok http 3000
```

Then go to your Meta app dashboard → WhatsApp → Configuration → Webhook and set:
- Callback URL: your ngrok URL + `/webhook`
- Verify token: whatever you put in `WEBHOOK_VERIFY_TOKEN`
- Subscribe to the `messages` field

Open `http://localhost:3000`, drop a file, enter a phone number with country code, and send.

## Notes

- Phone numbers go in as digits only, e.g. `14155552671`
- Read receipts only show up if the recipient has them turned on
- Message history resets when the server restarts (in-memory only)
- Max file size is 16 MB
