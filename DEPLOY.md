# Vizznity – deployment steps

## 1. Backend (Google Apps Script)
1. Open your existing Apps Script project. **First copy the current code into a backup file** (it was not supplied, so it is replaced, not merged).
2. Paste `apps-script/Code.gs` over the existing code. Existing sheet tabs are never modified; the script creates its own `Enquiries` and `Logs` tabs.
3. If the script is *not* bound to the spreadsheet: Project Settings → Script properties → add `SPREADSHEET_ID`.
4. Run `setup()` once and approve permissions (Sheets, send mail, Gmail aliases, external requests). It creates the tabs and two triggers (retry every 10 min, daily health check).
5. Deploy → **Manage deployments → Edit (pencil) → Version: New version → Deploy**. Execute as: **Me**. Who has access: **Anyone**. Editing the existing deployment keeps the same `/exec` URL used in `index.html`. (A brand-new deployment gives a new URL; then change `SCRIPT_URL` in index.html.)
6. Open the `/exec` URL in a browser: it should show `{"ok":true,"service":"vizznity-enquiry"}`.

## 2. Visitor acknowledgement sender (choose one)
- **Recommended – Zoho Mail API (sends as info@vizznity.com):** create a Zoho API client (api-console.zoho.in), scope `ZohoMail.messages.CREATE` (+ `ZohoMail.accounts.READ` to look up the account ID), generate a refresh token, then add Script properties: `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`, `ZOHO_ACCOUNT_ID`, and if you are not on the India data centre `ZOHO_ACCOUNTS_DOMAIN` / `ZOHO_MAIL_DOMAIN`.
- **Without Zoho properties:** the script uses a Gmail "Send mail as" alias for info@vizznity.com if one exists, otherwise it sends from the script owner's Google account with Reply-To info@vizznity.com. The `Ack Via` column in the sheet records which path was used.

## 3. Website
Upload `index.html` (replaces the old file), plus `favicon.ico` (site root, next to `index.html`) and the `Icon/` folder (including the new `favicon-*.png` files). The favicon links use root-absolute paths (`/favicon.ico`, `/Icon/...`), so these must sit at the root of vizznity.com.

## 4. Test before announcing (needs your live environment)
1. Submit a real enquiry with your own address. Check: a row in `Enquiries`, mail at info@vizznity.com (Reply-To = your address), acknowledgement in your inbox.
2. Open the acknowledgement → Show original: confirm SPF/DKIM/DMARC = PASS and the From address.
3. Double-click Send, and retry after switching your network off briefly: only one row should exist.
4. Temporarily break the Zoho secret: the row must show `Ack Failed`, the visitor must still get a reference, and `retryFailed` must fix it once restored.
5. Check `Logs` and Apps Script → Executions for errors.

## Operations
- `Internal Email Status` / `Acknowledgement Status` = Sent / Failed / Pending. "Sent" means accepted by the mail service, not delivered.
- Daily email to info@ if there are failures, rows older than 24 months to review for deletion (nothing is deleted automatically), or low mail quota.
- Old feedback rows already in your sheet fall under the 12-month retention in the Privacy Policy: delete or anonymise them.
