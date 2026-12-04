# steadfast-app
To run the frontend application, navigate to the steadfast-app directory and use the following commands:

```bash
cd steadfast-app
npm install
npm run dev
```
The application will be available at http://localhost:5173.

## Flattrade position protection

The **Lot-wise** switch changes protection scope, not row expansion. Disable outstanding broker stops and wait for cancellation before changing scope. **Target trailing** on a symbol applies to the whole position, or all open lots in Lot-wise mode. Expand a Lot-wise position to change an individual lot. The stop state, order ID, trigger, target and step come from the server; a pending or uncertain stop is not confirmed protection.

The Target Trailing switch above the table is a **new-entry default**. With both SL and target enabled, server-managed entries send `X-Steadfast-Target-Trail` with stop, target and trailing distances and monitor preference. The server arms protection after a verified fill; the tab does not need to stay open. Other virtual UI-monitored levels still require this tab and fresh quotes.

Manual exits for managed positions use the lot ledger, including selected symbols and Close All. An acknowledgment is not a fill. After partial acknowledgment or an uncertain result, check the broker status before retrying.

## Editable protection controls

Virtual stop-loss and target levels are enabled by default for server-managed entries. Their prices can be adjusted by typing or by holding the minus/plus controls. Holding the controls continuously repeats the point adjustment. The same press-and-hold behavior applies to Call/Put strike selection and editable broker SL-LMT triggers.

SL-LMT trigger edits are debounced before reaching the server. The stop-loss order dialog shows live LTP, sets the limit price to trigger minus one point by default, and disables manual limit editing until the edit icon is used.

Limit-order dialogs use blue styling for Buy actions and orange styling for Sell actions. SL-LMT dialogs use the same side color and place trigger and limit prices in the first row, with lots/quantity on the left and live LTP on the right in the second row.

Closed lot groups remain visible briefly after closure and are hidden from the desktop and mobile position tables after 10 seconds.

## Broker fund display

Broker-provided margin fields are used directly. `marginavailable` is displayed as Available and `marginused` as Used when present. The app only estimates Available by adding net P&L to fallback cash/payin funds when the broker does not return margin available.

# Join Our Telegram Channel

Stay updated by joining our [Telegram Channel](https://t.me/steadfastapp).